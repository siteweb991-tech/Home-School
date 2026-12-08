# Home School

Site pédagogique responsive de Med Amine Hdioud : mathématiques et physique-chimie, du collège au baccalauréat marocain.

## Lancer en local

Depuis le dossier du dépôt, avec Python 3 installé :

```sh
python -m http.server 8765
```

Ouvrir ensuite http://localhost:8765/. Un serveur HTTP est nécessaire pour charger les catalogues JSON et le lecteur PDF.

## Pages et fonctionnalités

- `index.html` : accueil, recherche avec suggestions, niveaux et présentation du professeur.
- `cours.html` : sélection du niveau, puis chapitres et documents PDF.
- `examens.html` : annales régionales et nationales, par matière, année et région ou filière.
- `lecteur.html` : lecteur PDF local avec navigation entre les pages, zoom et téléchargement.
- Connexion réelle et vidéos réservées aux comptes actifs. Le professeur crée les accès depuis `/admin`.

Les niveaux et matières sans cours sont désactivés automatiquement à partir de `courses.json`. Les années d’examens sans document ne sont pas proposées. Les animations respectent la préférence de réduction des mouvements.

## Documents

- 26 supports de cours locaux dans `pdf/`, décrits par `courses.json`.
- 195 annales locales dans `public/examens/`, décrites par `exams.json`.
- Les annales nationales référencées couvrent 2020 à 2025. Les archives régionales disponibles couvrent 2021 et 2022.

Les annales proviennent des archives de Moutamadris.ma. Leur provenance est conservée dans les champs `source` et `sourceUrl` du catalogue. Les documents gardent les droits de leurs auteurs respectifs ; ce dépôt ne leur attribue pas de nouvelle licence.

## Ajouter des ressources

Placer le PDF dans le dossier approprié puis ajouter une entrée dans le catalogue correspondant. Pour les examens locaux, conserver `local: true`, le chemin dans `url`, la provenance dans `sourceUrl`, ainsi que le type, la matière, l’année, la filière ou région, la langue et la session.

## Lecteur PDF

PDF.js 5.6.205 est fourni localement dans `public/vendor/pdfjs/`, avec sa licence Apache-2.0. Les fichiers PDF et le lecteur sont servis depuis le site, sans dépendance à un service externe. Les polices décoratives peuvent être chargées depuis Google Fonts.

## Hébergement

Le dépôt contient un site statique, sans étape de compilation. Servir le dossier racine avec un hébergement statique compatible avec les modules JavaScript. Les fichiers PDF sont inclus dans le dépôt.


## Backend Prof Amine intégré (31 octobre 2026)

Le design public est conservé : `style.css`, `header.js`, logo et illustrations inchangés. Les nouvelles pages de gestion utilisent les classes et couleurs existantes. La connexion utilise le dialogue déjà présent.

- `/admin` : création des accès élèves, activation/désactivation et remplacement du mot de passe, gestion du compte professeur, upload PDF/vidéo, compression facultative sur l’appareil, publication/masquage et suppression.
- `/video?id=…` : lecteur vidéo exigeant une session active. Aucun tableau de bord élève.
- `/courses.json` fusionne les 26 supports locaux avec les ressources publiées dans Supabase. Les 195 annales locales sont conservées.
- Backend repris de Prof Amine : vérification Supabase côté serveur, cookies HttpOnly/Secure/SameSite, rôles, contrôle d’origine, RLS, stockage R2 privé, segments de 8 Mio et quota transactionnel de 15 Go incluant les envois réservés.
- Les deux sites partagent les comptes, les tables `pa_*`, le bucket `prof-amine-media` et le quota de 15 Go. Une modification de ressource ou d’accès depuis Home-School s’applique également à Prof Amine. Les fichiers locaux historiques restent statiques et ne consomment pas ce quota R2 ; seuls les ajouts de l’administration sont gérés dans R2 et supprimables depuis celle-ci.
- Home School ne fixe aucun plafond d’élèves. L’administration charge les comptes Supabase par pages de 1 000 et la protection des connexions est isolée par compte, afin que des élèves partageant le même réseau ne se bloquent pas mutuellement. Les quotas d’utilisation du forfait Supabase restent applicables.
- Le classement géré par ce backend reste identique à Prof Amine : Tronc commun, 1re Bac, 2e Bac ; maths et physique. Les niveaux collège restent visibles, sans upload collège dans cette version.

### Déployer avec le backend

Node.js 22+, `npm install`, `npm run build`, `npm run deploy`. Le déploiement complet utilise Cloudflare Worker (`home-school`) ; l’ancien hébergement statique Vercel ne suffit pas pour exécuter ces API. Le domaine Prof Amine existant n’est pas remplacé. URL : https://home-school.siteweb991.workers.dev.

Le fichier `.env`, ignoré par Git, doit fournir `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY`. Aucune clé n’est envoyée au navigateur. Le build copie uniquement les fichiers publics dans `dist/` ; Worker, tests et secrets en sont exclus.

`npm test` exécute les 23 tests locaux. `node tests/integration.mjs` teste l’hébergement complet, crée un élève et un fichier techniques puis les retire. Ce test local utilise les identifiants de démonstration présents sur cette machine dans le projet Prof Amine ; adaptez leur emplacement pour une autre machine. Il partage les données et limites de connexion avec le site Prof Amine.

## Ordre des ressources ajout�es

Dans `/admin`, chaque ressource poss�de un champ **Ordre** modifiable apr�s ajout. Enregistrer un entier de 1 � 1 000 000 ; un num�ro plus petit appara�t avant. Vider le champ r�tablit le classement automatique (plus r�centes en premier). Les �galit�s conservent l�ordre existant. Le classement respecte les regroupements du catalogue (niveau, mati�re, th�me, chapitre). Les supports statiques historiques restent en automatique.

Ces pr�f�rences sont enregistr�es dans le bucket R2 existant, sous `settings/resource-order.json`, sans modifier les m�dias ni le sch�ma Supabase. Une �criture conditionnelle �vite de perdre des changements concurrents. Un seul petit objet est lu par chargement du catalogue ; aucune requ�te par document. Seul le compte professeur actif peut modifier cet ordre. Aucune cl� suppl�mentaire ni migration SQL n�cessaire.
