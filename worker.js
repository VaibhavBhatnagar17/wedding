/* Both addresses serve this same site. On mahakwedsvaibhav.in the front door
   is Mahak's card, so the address and the WhatsApp preview both read
   "Mahak & Vaibhav". Every other file is served as itself. */
function ranged(request, response) {
  const range = request.headers.get('Range');
  if (!range || response.status === 206 || !response.ok) return Promise.resolve(response);
  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!match) return Promise.resolve(response);
  return response.arrayBuffer().then(function (buf) {
    const size = buf.byteLength;
    let start = match[1] ? Number(match[1]) : 0;
    let end = match[2] ? Number(match[2]) : size - 1;
    if (!match[1] && match[2]) {
      start = Math.max(0, size - Number(match[2]));
      end = size - 1;
    }
    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size, 'Accept-Ranges': 'bytes' } });
    }
    end = Math.min(end, size - 1);
    const headers = new Headers(response.headers);
    headers.set('Accept-Ranges', 'bytes');
    headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
    headers.set('Content-Length', String(end - start + 1));
    return new Response(buf.slice(start, end + 1), { status: 206, headers: headers });
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const home = path === '/' || path === '/index' || path === '/index.html';
    if (home && /mahakwedsvaibhav/i.test(url.hostname)) {
      url.pathname = '/mahak.html';
      return env.ASSETS.fetch(new Request(url, request));
    }
    const response = await env.ASSETS.fetch(request);
    if (/\.(mp4|m4a)$/i.test(url.pathname)) return ranged(request, response);
    return response;
  }
};
