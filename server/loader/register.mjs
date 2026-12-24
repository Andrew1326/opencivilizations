/**
 * Lets plain Node run the compiled server in dist/:
 *   node --import ./loader/register.mjs dist/server/src/index.js
 * See hooks.mjs for what is resolved.
 */
import { register } from 'node:module';

register('./hooks.mjs', import.meta.url);
