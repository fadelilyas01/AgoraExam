# Politique de Sécurité & Intégrité — AgoraExam

## Modèle de Gouvernance Open-Source

Le code source d'**AgoraExam** est public pour garantir la transparence et l'auditabilité académique (conformité RGPD, zéro boîte noire, zéro serveur distant).  
Toutefois, **seul le mainteneur officiel (`@fadelilyas01`) est autorisé à modifier la branche principale `main` et à publier les binaires officiels**.

### Protection recommandée sur GitHub (Settings → Rules → Rulesets sur `main`)
Pour verrouiller définitivement la branche `main` contre toute modification non autorisée :
1. **Restrict deletions** & **Block force pushes** : activés.
2. **Require a pull request before merging** : activé, avec **Require review from Code Owners** (`@fadelilyas01`) et **Dismiss stale approvals on new push**.
3. **Require status checks to pass** : exiger `Security, Tests & Build Gate`.
4. **Require signed commits** : exiger des commits signés GPG ou SSH.
5. **Restrict creations / updates** : limiter le push direct exclusivement à `@fadelilyas01`.

### Protection Anti-Fork & Intégrité des Binaires
Même si un tiers clone ce dépôt et recompile une version modifiée d'AgoraExam :
- Chaque exécution calcule en temps réel le **SHA-256 du binaire exécutable** (`binary_sha256`).
- Ce hash est scellé dans le reçu d'examen (**Ed25519**) et combiné dans la **ConfigKey** (`.agoraexam`).
- Toute divergence avec les empreintes officielles publiées dans `SHA256SUMS-*.txt` des releases GitHub invalide immédiatement le binaire non officiel.

## Signaler une vulnérabilité
Merci d'utiliser les **GitHub Security Advisories** privées du dépôt plutôt qu'une issue publique pour signaler toute faille de sécurité.
