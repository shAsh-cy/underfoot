import mime from 'mime';
const extensions = mime.getAllExtensions('text/html; charset=utf-8');
console.log(extensions === null ? null : [...extensions].join());
