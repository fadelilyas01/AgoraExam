use crate::error::ProctorError;
use std::net::IpAddr;
use std::str::FromStr;
use zeroize::Zeroizing;

/// Vérifie de façon stricte si une adresse IP est privée, locale, CGNAT ou métadonnées cloud (CWE-918)
pub fn is_forbidden_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ipv4) => {
            let octets = ipv4.octets();
            let is_loopback = octets[0] == 127;
            let is_unspecified = octets[0] == 0;
            let is_broadcast = ipv4.is_broadcast();
            let is_rfc1918 = octets[0] == 10
                || (octets[0] == 172 && (16..=31).contains(&octets[1]))
                || (octets[0] == 192 && octets[1] == 168);
            let is_link_local = octets[0] == 169 && octets[1] == 254;
            let is_cgnat = octets[0] == 100 && (64..=127).contains(&octets[1]);
            let is_multicast = ipv4.is_multicast();

            is_loopback
                || is_unspecified
                || is_broadcast
                || is_rfc1918
                || is_link_local
                || is_cgnat
                || is_multicast
        }
        IpAddr::V6(ipv6) => {
            // Vérifier également les adresses IPv4 mappées en IPv6 (::ffff:127.0.0.1)
            if let Some(mapped_v4) = ipv6.to_ipv4_mapped() {
                return is_forbidden_ip(IpAddr::V4(mapped_v4));
            }
            let is_loopback = ipv6.is_loopback();
            let is_unspecified = ipv6.is_unspecified();
            let is_unique_local = (ipv6.segments()[0] & 0xfe00) == 0xfc00;
            let is_link_local = (ipv6.segments()[0] & 0xffc0) == 0xfe80;
            let is_multicast = ipv6.is_multicast();

            is_loopback || is_unspecified || is_unique_local || is_link_local || is_multicast
        }
    }
}

/// Valide et assainit l'URL Moodle (contrôle syntaxique et IP littérale - CWE-918)
/// En release, localhost et 127.0.0.1 sont strictement interdits.
pub fn valider_url_moodle(url: &str) -> Result<String, ProctorError> {
    let parsed = reqwest::Url::parse(url.trim()).map_err(|_| ProctorError::InvalidMoodleUrl)?;

    let is_https = parsed.scheme() == "https";
    let host_str = parsed.host_str().ok_or(ProctorError::InvalidMoodleUrl)?;
    let lower_host = host_str.to_lowercase();

    // Autoriser localhost uniquement en build de développement (debug_assertions)
    let is_local_dev = cfg!(debug_assertions)
        && (lower_host == "localhost" || lower_host == "127.0.0.1");

    if !is_https && !is_local_dev {
        tracing::error!(url = %url, "SSRF Guard : Le protocole doit obligatoirement être HTTPS.");
        return Err(ProctorError::InvalidMoodleUrl);
    }

    // Bloquer toute URL embarquant des credentials (user:pass@host)
    if !parsed.username().is_empty() || parsed.password().is_some() {
        tracing::error!("SSRF Guard : Informations d'authentification dans l'URL interdites.");
        return Err(ProctorError::InvalidMoodleUrl);
    }

    if !is_local_dev {
        let stripped_host = lower_host.trim_start_matches('[').trim_end_matches(']');
        if let Ok(ip) = IpAddr::from_str(stripped_host) {
            if is_forbidden_ip(ip) {
                tracing::error!(
                    url = %url,
                    ip = %ip,
                    "SSRF Guard : Adresse IP privée, locale ou métadonnées cloud bloquée."
                );
                return Err(ProctorError::InvalidMoodleUrl);
            }
        } else {
            let forbidden_metadata_domains = [
                "metadata.google.internal",
                "instance-data",
                "metadata.azure.com",
            ];
            for target in &forbidden_metadata_domains {
                if lower_host == *target || lower_host.ends_with(&format!(".{}", target)) {
                    tracing::error!(url = %url, target = %target, "SSRF Guard : Métadonnées cloud bloquées.");
                    return Err(ProctorError::InvalidMoodleUrl);
                }
            }

            if lower_host.ends_with(".internal")
                || lower_host.ends_with(".local")
                || lower_host.ends_with(".localhost")
                || lower_host.ends_with(".lan")
                || lower_host == "localhost"
            {
                tracing::error!(url = %url, host = %lower_host, "SSRF Guard : Domaine local/interne bloqué.");
                return Err(ProctorError::InvalidMoodleUrl);
            }
        }
    }

    let port_suffix = if let Some(p) = parsed.port() {
        format!(":{}", p)
    } else {
        String::new()
    };
    Ok(format!("{}://{}{}", parsed.scheme(), host_str, port_suffix))
}

/// Validation SSRF complète avec résolution DNS préalable (protection anti-DNS Rebinding - CWE-918)
pub async fn valider_url_moodle_avec_dns(url: &str) -> Result<String, ProctorError> {
    let safe_url = valider_url_moodle(url)?;
    let parsed = reqwest::Url::parse(&safe_url).map_err(|_| ProctorError::InvalidMoodleUrl)?;
    let host = parsed.host_str().ok_or(ProctorError::InvalidMoodleUrl)?;
    let port = parsed.port_or_known_default().unwrap_or(443);

    let is_local_dev = cfg!(debug_assertions)
        && (host.eq_ignore_ascii_case("localhost") || host == "127.0.0.1");

    if !is_local_dev {
        let resolved_addrs = tokio::net::lookup_host((host, port))
            .await
            .map_err(|_| ProctorError::InvalidMoodleUrl)?;

        let mut count = 0usize;
        for socket_addr in resolved_addrs {
            count += 1;
            if is_forbidden_ip(socket_addr.ip()) {
                tracing::error!(
                    host = %host,
                    resolved_ip = %socket_addr.ip(),
                    "SSRF Guard (DNS) : Le domaine pointe vers une IP privée ou interdite."
                );
                return Err(ProctorError::InvalidMoodleUrl);
            }
        }

        if count == 0 {
            return Err(ProctorError::InvalidMoodleUrl);
        }
    }

    Ok(safe_url)
}

/// Envoie la requête d'expulsion à Moodle avec politique de retry et backoff exponentiel
pub async fn expulser_avec_retry(
    client: &reqwest::Client,
    safe_moodle_url: &str,
    wstoken: &str,
    attempt_id: u64,
) -> Result<(), ProctorError> {
    // Re-vérification DNS anti-rebinding juste avant l'appel sortant
    let verified_url = valider_url_moodle_avec_dns(safe_moodle_url).await?;

    let wstoken_secure = Zeroizing::new(wstoken.to_string());
    let endpoint = format!("{}/webservice/rest/server.php", verified_url);
    let attempt_str = attempt_id.to_string();

    let params = [
        ("wstoken", wstoken_secure.as_str()),
        ("wsfunction", "mod_quiz_process_attempt"),
        ("moodlewsrestformat", "json"),
        ("attemptid", &attempt_str),
        ("finishattempt", "1"),
        ("timeup", "0"),
    ];

    let backoffs = [
        std::time::Duration::from_millis(500),
        std::time::Duration::from_millis(1500),
        std::time::Duration::from_millis(3000),
    ];

    let mut last_err = ProctorError::MoodleApiError;

    for (attempt_num, backoff) in backoffs.iter().enumerate() {
        tracing::info!(
            attempt = attempt_num + 1,
            max_attempts = backoffs.len(),
            "Envoi de la clôture Moodle (retry policy active)..."
        );

        match client.post(&endpoint).form(&params).send().await {
            Ok(response) => {
                if response.status().is_success() {
                    tracing::info!("Moodle attempt #{} clôturée avec succès.", attempt_id);
                    return Ok(());
                } else {
                    tracing::warn!(status = %response.status(), "Code HTTP Moodle non-200 reçu.");
                    last_err = ProctorError::MoodleApiError;
                }
            }
            Err(e) => {
                tracing::warn!(error = ?e, "Échec de connexion réseau vers Moodle.");
                last_err = ProctorError::NetworkError("Échec de connexion au serveur Moodle".to_string());
            }
        }

        if attempt_num + 1 < backoffs.len() {
            tokio::time::sleep(*backoff).await;
        }
    }

    Err(last_err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_valider_url_moodle_autorise_domaines_avec_chiffres() {
        let res = valider_url_moodle("https://moodle.univ-paris10.fr/quiz");
        assert!(res.is_ok(), "moodle.univ-paris10.fr devrait être accepté");
        assert_eq!(res.unwrap(), "https://moodle.univ-paris10.fr");

        let res2 = valider_url_moodle("https://top10.education.gouv.fr/examen");
        assert!(res2.is_ok(), "top10.education.gouv.fr devrait être accepté");
    }

    #[test]
    fn test_valider_url_moodle_bloque_ips_privees_et_metadata() {
        assert!(valider_url_moodle("https://10.0.0.1/webservice").is_err());
        assert!(valider_url_moodle("https://172.16.0.1/webservice").is_err());
        assert!(valider_url_moodle("https://172.31.255.254/webservice").is_err());
        assert!(valider_url_moodle("https://192.168.1.1/webservice").is_err());
        assert!(valider_url_moodle("https://169.254.169.254/latest/meta-data").is_err());
        assert!(valider_url_moodle("https://127.0.0.2/test").is_err());
        assert!(valider_url_moodle("https://metadata.google.internal/test").is_err());
        assert!(valider_url_moodle("https://moodle.corp.internal").is_err());
        assert!(valider_url_moodle("https://user:pass@moodle.univ.fr").is_err());
    }

    #[test]
    fn test_ipv6_mapped_ipv4_blocked() {
        let mapped: IpAddr = "::ffff:127.0.0.1".parse().unwrap();
        assert!(is_forbidden_ip(mapped));
        let mapped_meta: IpAddr = "::ffff:169.254.169.254".parse().unwrap();
        assert!(is_forbidden_ip(mapped_meta));
    }
}
