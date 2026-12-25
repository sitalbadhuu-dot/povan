// `npm run init-catalog` — loads the 18 standard categories (with subcategories) into a real database.
// The server does this itself when it starts with no categories; run it to restore ones that were deleted.
// This is NOT demo data: records are not flagged as samples and no users, vendors or products are created.
import { closeStore, initStore } from '../db';
import { addStandardCategories } from '../lib/bootstrap';

await initStore();
const added = await addStandardCategories();
await closeStore();
console.log(`init-catalog: added ${added} categor${added === 1 ? 'y' : 'ies'}; existing ones were left unchanged.`);
process.exit(0);
