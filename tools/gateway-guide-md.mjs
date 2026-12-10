// Rewrites docs/modules/gateway-guide.md from the in-app guide data. Run after editing js/modules/candela-sales/domain/guide.js.
import { writeFileSync } from 'node:fs';
import { guideMarkdown } from '../js/modules/candela-sales/domain/guide.js';

writeFileSync(new URL('../docs/modules/gateway-guide.md', import.meta.url), guideMarkdown());
console.log('docs/modules/gateway-guide.md written');
