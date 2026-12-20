use serde::{Deserialize, Serialize};
use sysinfo::Networks;

/// Résultat de l'analyse d'environnement virtuel / hyperviseur (Issue #13)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HypervisorReport {
    pub detected: bool,
    pub vendor: Option<String>,
    pub evidence: Vec<String>,
    pub bypassed_for_dev: bool,
}

/// Préfixes MAC OUI réservés aux hyperviseurs (VirtualBox, VMware, Parallels, QEMU/KVM)
const HYPERVISOR_MAC_OUIS: &[(&str, &str)] = &[
    ("08:00:27", "VirtualBox"),
    ("0a:00:27", "VirtualBox"),
    ("00:05:69", "VMware"),
    ("00:0c:29", "VMware"),
    ("00:1c:14", "VMware"),
    ("00:50:56", "VMware"),
    ("00:1c:42", "Parallels"),
    ("52:54:00", "QEMU/KVM"),
];

/// Chaînes DMI/BIOS caractéristiques d'une machine virtuelle
const HYPERVISOR_DMI_KEYWORDS: &[(&str, &str)] = &[
    ("virtualbox", "VirtualBox"),
    ("vbox", "VirtualBox"),
    ("vmware", "VMware"),
    ("qemu", "QEMU/KVM"),
    ("bochs", "Bochs"),
    ("parallels", "Parallels"),
    ("kvm", "QEMU/KVM"),
];

/// Identifie si une adresse MAC appartient à un hyperviseur connu
pub fn match_hypervisor_mac_oui(mac_lower: &str) -> Option<&'static str> {
    let trimmed = mac_lower.trim().to_lowercase();
    for (prefix, vendor) in HYPERVISOR_MAC_OUIS {
        if trimmed.starts_with(prefix) {
            return Some(*vendor);
        }
    }
    None
}

/// Identifie si une chaîne BIOS/DMI correspond à un hyperviseur connu
pub fn match_hypervisor_dmi(raw: &str) -> Option<&'static str> {
    let lower = raw.to_lowercase();
    for (kw, vendor) in HYPERVISOR_DMI_KEYWORDS {
        if lower.contains(kw) {
            return Some(*vendor);
        }
    }
    None
}

fn inspect_bios_dmi() -> Option<(&'static str, String)> {
    #[cfg(target_os = "linux")]
    {
        for path in [
            "/sys/class/dmi/id/sys_vendor",
            "/sys/class/dmi/id/product_name",
            "/sys/class/dmi/id/board_vendor",
        ] {
            if let Ok(content) = std::fs::read_to_string(path) {
                if let Some(vendor) = match_hypervisor_dmi(&content) {
                    return Some((vendor, format!("DMI {}: {}", path, content.trim())));
                }
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        if let Ok(output) = std::process::Command::new("sysctl")
            .args(["-n", "hw.model"])
            .output()
        {
            let text = String::from_utf8_lossy(&output.stdout);
            if let Some(vendor) = match_hypervisor_dmi(&text) {
                return Some((vendor, format!("macOS hw.model: {}", text.trim())));
            }
        }
    }

    #[cfg(target_os = "windows")]
    {
        if let Ok(output) = std::process::Command::new("reg")
            .args([
                "query",
                r"HKLM\HARDWARE\DESCRIPTION\System\BIOS",
                "/v",
                "SystemManufacturer",
            ])
            .output()
        {
            let text = String::from_utf8_lossy(&output.stdout);
            if let Some(vendor) = match_hypervisor_dmi(&text) {
                return Some((vendor, format!("BIOS SystemManufacturer: {}", vendor)));
            }
        }
    }

    None
}

/// Exécute l'audit complet Anti-VM (MAC OUI + BIOS/DMI + flag dev AGORA_ALLOW_VM=1)
pub fn inspecter_environnement_virtuel(process_vm_suspected: bool) -> HypervisorReport {
    let mut evidence: Vec<String> = Vec::new();
    let mut detected_vendor: Option<String> = None;

    if process_vm_suspected {
        evidence.push("Service invité d'hyperviseur détecté dans les processus".to_string());
    }

    // 1. Inspection BIOS / DMI
    if let Some((vendor, detail)) = inspect_bios_dmi() {
        detected_vendor = Some(vendor.to_string());
        evidence.push(detail);
    }

    // 2. Inspection des préfixes MAC OUI des interfaces réseau
    let networks = Networks::new_with_refreshed_list();
    for (iface_name, data) in &networks {
        let mac = data.mac_address();
        if mac.is_unspecified() {
            continue;
        }
        let mac_str = mac.to_string();
        if let Some(vendor) = match_hypervisor_mac_oui(&mac_str) {
            if detected_vendor.is_none() {
                detected_vendor = Some(vendor.to_string());
            }
            evidence.push(format!(
                "Interface réseau {} avec préfixe MAC {} ({})",
                iface_name,
                &mac_str[..8],
                vendor
            ));
        }
    }

    let detected = !evidence.is_empty();
    let bypassed_for_dev = detected && crate::security::is_vm_allowed_by_env();

    HypervisorReport {
        detected,
        vendor: detected_vendor,
        evidence,
        bypassed_for_dev,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_hypervisor_mac_oui_detection() {
        assert_eq!(match_hypervisor_mac_oui("08:00:27:ab:cd:ef"), Some("VirtualBox"));
        assert_eq!(match_hypervisor_mac_oui("00:0c:29:11:22:33"), Some("VMware"));
        assert_eq!(match_hypervisor_mac_oui("52:54:00:99:88:77"), Some("QEMU/KVM"));
        assert_eq!(match_hypervisor_mac_oui("ac:de:48:00:11:22"), None);
    }

    #[test]
    fn test_hypervisor_dmi_detection() {
        assert_eq!(match_hypervisor_dmi("innotek GmbH VirtualBox"), Some("VirtualBox"));
        assert_eq!(match_hypervisor_dmi("VMware, Inc."), Some("VMware"));
        assert_eq!(match_hypervisor_dmi("Apple Inc. MacBookPro18,3"), None);
        assert_eq!(match_hypervisor_dmi("LENOVO ThinkPad X1"), None);
    }
}
