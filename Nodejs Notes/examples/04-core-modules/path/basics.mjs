// file: path/basics.mjs
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

console.log('join    ', path.join('/srv/app', 'uploads', '../config', 'db.json'));
console.log('resolve ', path.resolve('/srv/app', 'uploads', '/etc', 'passwd'));
console.log('resolve ', path.resolve('relative.txt').startsWith(process.cwd()));
console.log('parse   ', path.parse('/srv/app/uploads/photo.tar.gz'));
console.log('ext     ', path.extname('archive.tar.gz'), path.extname('.env'), path.extname('README'));
console.log('relative', path.relative('/srv/app/src', '/srv/app/uploads/a.png'));
console.log('win32   ', path.win32.join('C:\\app', 'uploads', 'a.png'), '| posix', path.posix.sep);
console.log('url     ', fileURLToPath('file:///srv/my%20app/a.js'), pathToFileURL('/srv/my app/a.js').href);
