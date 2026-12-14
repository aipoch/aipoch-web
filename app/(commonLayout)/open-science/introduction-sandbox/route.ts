// The fixed outer document constrains navigation of its inner browsing context. Only the inner
// document executes authored HTML. Both inherit the opaque iframe sandbox and response policy.
const policy = [
  "default-src 'none'",
  "script-src 'unsafe-inline' data: blob:",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data:',
  'media-src data: blob:',
  "frame-src 'none'",
  "worker-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
  "webrtc 'block'",
  'sandbox allow-scripts'
].join('; ')

const inner = `<!doctype html><meta charset="utf-8"><meta http-equiv="x-dns-prefetch-control" content="off"><script>
(() => {
  function init(event) {
    if (event.source !== parent || event.data !== 'open-science:introduction' ||
        event.ports.length !== 1) return;
    removeEventListener('message', init);
    const port = event.ports[0];
    port.onmessage = ({ data: parts }) => {
      port.onmessage = null;
      const send = port.postMessage.bind(port);
      document.open();
      const urls = new Map();
      const fileIds = new Map();
      const html = parts.map(part => {
        if (typeof part === 'string') return part;
        if (!urls.has(part)) {
          const url = URL.createObjectURL(part.blob);
          urls.set(part, url);
          fileIds.set(url, part.fileId);
        }
        return 'src="' + urls.get(part) + '"';
      }).join('');

      const closest = Function.call.bind(Element.prototype.closest);
      const attribute = Function.call.bind(Element.prototype.getAttribute);
      const path = Function.call.bind(Event.prototype.composedPath);
      const cancel = Function.call.bind(Event.prototype.preventDefault);
      const imageSrc = Function.call.bind(
        Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'currentSrc').get);
      const imageWidth = Function.call.bind(
        Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'naturalWidth').get);
      const imageFile = fileIds.get.bind(fileIds);
      const Image = HTMLImageElement;
      const ElementType = Element;
      const imageId = target => {
        if (!(target instanceof Image) || !imageWidth(target) ||
            closest(target, 'a,button,[role="button"]')) return;
        return imageFile(imageSrc(target));
      };
      const firstIsFragment = href => href.trimStart()[0] === '#';

      addEventListener('load', event => {
        const image = event.target;
        if (!imageId(image)) return;
        image.tabIndex = 0;
        image.style.cursor = 'pointer';
        image.setAttribute('role', 'link');
        if (!attribute(image, 'aria-label') && !attribute(image, 'aria-labelledby'))
          image.setAttribute('aria-label', attribute(image, 'alt') || 'Open attachment image');
      }, true);
      addEventListener('keydown', event => {
        if (!event.isTrusted || event.key !== 'Enter' || event.repeat) return;
        const fileId = imageId(path(event)[0]);
        if (fileId) {
          cancel(event);
          send({ fileId });
        }
      }, true);
      const click = event => {
        const target = path(event)[0];
        if (!(target instanceof ElementType)) return;
        const anchor = closest(target, 'a,area[href]');
        if (anchor) {
          const href = attribute(anchor, 'href') ?? attribute(anchor, 'xlink:href');
          if (!href) return;
          cancel(event);
          if (firstIsFragment(href)) {
            location.hash = href.trim();
            return;
          }
          if (event.isTrusted) send({ href });
          return;
        }
        const fileId = imageId(target);
        if (event.isTrusted && fileId) {
          cancel(event);
          send({ fileId });
        }
      };
      addEventListener('click', click, true);
      addEventListener('auxclick', click, true);

      // Older engines do not enforce the WebRTC directive in the authored document.
      for (const api of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'mozRTCPeerConnection']) {
        const descriptor = Object.getOwnPropertyDescriptor(window, api);
        if (!descriptor || descriptor.configurable || descriptor.writable) {
          Object.defineProperty(window, api, { value: undefined, configurable: false, writable: false });
        }
      }
      document.write(html);
      document.close();
      send('ready');
    };
  }
  addEventListener('message', init);
})();
</script>`

const document = `<!doctype html><meta charset="utf-8">
<style>html,body,iframe{width:100%;height:100%;margin:0;border:0;display:block;color-scheme:light}</style>
<iframe title="HTML introduction document" referrerpolicy="no-referrer" srcdoc="${inner
  .replaceAll('&', '&amp;')
  .replaceAll('"', '&quot;')}"></iframe>
<script>
(() => {
  const guest = document.querySelector('iframe').contentWindow;
  function init(event) {
    if (event.source !== parent || event.data !== 'open-science:introduction' ||
        event.ports.length !== 1) return;
    removeEventListener('message', init);
    guest.postMessage(event.data, '*', [event.ports[0]]);
  }
  addEventListener('message', init);
})();
</script>`

export function GET() {
  return new Response(document, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': policy,
      'Connection-Allowlist': '()',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-DNS-Prefetch-Control': 'off'
    }
  })
}
