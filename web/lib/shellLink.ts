// One view of a terminal tab on the Pi (pi/userd.py): keys go out, output comes in. A round trip through Cloudflare can take most
// of a second, so nothing here waits for one: output is one reply that goes on, and keys leave while earlier ones are on their
// way (numbered, so the Pi puts them in order and takes each once). mobile/lib/terminal.dart (ShellSession) does the same.

export type Ask = (path: string, init: RequestInit) => Promise<Response | null>; // null: no answer
type Options = {
  id: string;
  stream: boolean; // the Pi's service can do this; an older one gets one request at a time
  ask: Ask;
  signal: AbortSignal; // the page is done with this view
  write: (bytes: Uint8Array) => void;
  lost: () => void; // the Pi let go of this view, the tab is still there: open a new one
  ended: (answer: Response | null) => void;
  patience?: { first: number; silent: number; pause: number }; // ms, for tests
};

const FLYING = 3; // input requests under way at once; what is typed beyond that goes together
const MISSES = 20; // seconds without the Pi before giving up

export function openLink({ id, stream, ask, signal, write, lost, ended, patience = { first: 5000, silent: 40_000, pause: 1000 } }: Options) {
  let over = false;
  const done = () => over || signal.aborted;
  const pause = () => new Promise((r) => setTimeout(r, patience.pause));
  const gap = (res: Response | null) => !res || res.status === 409 || (stream ? res.status >= 500 : res.status === 502); // a short one is not the end

  let pending = new Uint8Array(0);
  let flying = 0;
  let next = 0;

  function flush() {
    while (pending.length && flying < (stream ? FLYING : 1) && !done()) {
      const chunk = pending.slice(0, 8000);
      pending = pending.slice(chunk.length);
      flying++;
      deliver(chunk, stream ? `?n=${next++}` : "").finally(() => {
        flying--;
        flush();
      });
    }
  }

  async function deliver(chunk: Uint8Array<ArrayBuffer>, number: string) {
    for (let misses = 0; !done(); ) {
      const res = await ask(`term/${id}/input${number}`, { method: "POST", body: new Blob([chunk]) });
      // no reply: the same number again (the Pi knows if it has it). Without a number it could arrive twice.
      if (res?.ok || !number || !gap(res) || ++misses > MISSES) return;
      await pause();
    }
  }

  async function read() {
    let at = 0; // bytes of output so far: a new request goes on from there
    let flows = stream;
    let flowed = false; // a stream did get through
    for (let misses = 0; !done(); ) {
      const stop = new AbortController();
      let late = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const within = (ms: number) => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          late = true;
          stop.abort();
        }, ms);
      };
      if (flows) within(patience.first); // the Pi says something at once; if that doesn't get here, something on the way holds streams back
      let heard = false;
      const res = await ask(`term/${id}/output${stream ? `?from=${at}${flows ? "&stream=1" : ""}` : ""}`, { signal: AbortSignal.any([signal, stop.signal]) });
      if (res?.ok) {
        const reader = res.body!.getReader();
        for (;;) {
          const part = await reader.read().catch(() => null);
          if (!part || part.done) {
            if (part) heard = true;
            break;
          }
          heard = true;
          flowed = flows;
          if (flows) within(patience.silent); // it says something every 15 seconds; longer silence is a dead connection
          const bytes = part.value.includes(0) ? part.value.filter((b) => b) : part.value; // NUL: only a sign of life
          at += bytes.length;
          if (bytes.length && !done()) write(bytes);
        }
      }
      clearTimeout(timer);
      if (done()) return;
      if (heard) misses = 0;
      else if (flows && late && !flowed) flows = false; // from now on: ask for complete replies, again and again
      else if (res?.status === 404 && stream) {
        over = true;
        return lost();
      } else if ((res?.ok || gap(res)) && ++misses <= MISSES) await pause();
      else {
        over = true;
        return ended(res);
      }
    }
  }
  read();

  return {
    type(bytes: Uint8Array) {
      const more = new Uint8Array(pending.length + bytes.length);
      more.set(pending);
      more.set(bytes, pending.length);
      pending = more;
      flush();
    },
  };
}
