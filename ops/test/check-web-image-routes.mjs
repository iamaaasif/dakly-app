import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import process from 'node:process';

const { rewrites } = JSON.parse(readFileSync('.next/routes-manifest.json', 'utf8'));

const apiOrigin = 'http://api:4000';
const routes = new Map(rewrites.afterFiles.map(({ source, destination }) => [source, destination]));
assert.equal(routes.get('/api/:path*'), apiOrigin + '/:path*');
assert.equal(routes.get('/support/api/:path*'), apiOrigin + '/support/:path*');
assert.equal(routes.get('/support/exchange'), apiOrigin + '/support/exchange');
assert.equal(process.env.WEB_API_URL, apiOrigin);
