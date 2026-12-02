### Consignes JS:

- Si probleme de version pnpm, utiliser `corepack enable pnpm` qui devrait automatiquement utiliser la bonne version
- Ne pas modifier les classes qui ont un commentaire: `// WARN: Should not be changed during the exercise
`
- Pour lancer les tests: `pnpm test`
  - integration only in watch mode `pnpm test:integration`
  - unit only in watch mode `pnpm test:unit`

## Refactoring (état final)

**Architecture** — Strategy + séparation des couches, injection `awilix` :
```
controller (Zod) → ProcessOrderService → ProductHandlerFactory
                                         ├─ Normal | Seasonal | Expirable
                                         └─ OrderRepository · ProductRepository (Drizzle)
```
- `ProcessOrderService` : charge la commande, calcule `now` une fois, délègue, retourne `orderId`.
- Handlers par type (Strategy) : `Normal`, `Seasonal`, `Expirable` ; extension sans modifier le controller (SRP/OCP).
- Repositories : `OrderRepository.findWithProducts`, `ProductRepository.save` (seuls à connaître Drizzle).

**Tests** — 29 tests d'intégration de caractérisation (HTTP/DB/notifications figés) + unitaires (handlers, service, factory).
`pnpm test` (tout) ; `pnpm test:integration` / `pnpm test:unit` (watch).

**Comportements conservés volontairement** : avant-saison garde `available` ; bornes de saison strictes (`>`/`<`) ; EXPIRABLE stock 0 notifié comme expiré ; `expiry = now` traité comme expiré ; NORMAL sans stock ni leadTime ignoré ; type inconnu ignoré ; commande absente → 500 ; `expiryDate` null à l'exécution malgré le type `Date` du port WARN (cast ciblé).

**Hypothèses** : dates de saison fournies pour SEASONAL, expiration pour EXPIRABLE ; `now` = date système ; traitement séquentiel des produits.

**Reste à faire** : 404 pour commande absente, transactions sur les écritures, horloge injectable (`Clock`).
