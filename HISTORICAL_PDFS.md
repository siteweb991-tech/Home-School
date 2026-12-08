# Gestion des PDF historiques

Les 26 PDF historiques sont visibles dans l'administration du professeur, avec les commandes de publication, masquage, classement et suppression.

Le build vérifie que chaque entrée de `courses.json` correspond à un PDF présent. Le manifeste `worker/legacy-catalog.json` conserve son identifiant stable, sa taille, son empreinte SHA-256 et son nombre de pages.

Les fichiers restent hébergés dans les assets Cloudflare : aucun doublon ni transfert vers R2 n'est nécessaire. Les états de publication et les suppressions sont conservés dans `settings/legacy-resources.json` du bucket R2 existant. Le compte professeur est obligatoire pour les modifier.

Un document masqué disparaît du catalogue public et reste accessible au professeur connecté. Une suppression retire le document de la gestion et bloque son accès (404), y compris sur son ancien lien `/pdf/...`. Les fichiers sources restent dans Git comme sauvegarde. Une régénération du site ne rétablit pas les documents supprimés ou masqués.

Le quota de stockage R2 continue de compter les fichiers ajoutés depuis le formulaire ; les PDF historiques utilisent les assets statiques.
