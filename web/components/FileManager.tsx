"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, File, Folder, FolderPlus, Link2, LoaderCircle, Pencil, Trash2, Upload } from "lucide-react";
import { size, when } from "@/lib/homelab";
import Locked, { reason, shell } from "./Locked";

const ROOTS = [
  { id: "home", label: "Home" },
  { id: "data", label: "Data" },
] as const;
type Item = { name: string; dir: boolean; link: boolean; size: number; at: number };

const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : size(Math.round(n / 1048576)));
const join = (...parts: string[]) => parts.filter(Boolean).join("/");

function Browser({ onLocked }: { onLocked: () => void }) {
  const [at, setAt] = useState<{ root: string; path: string }>({ root: "home", path: "" });
  const [items, setItems] = useState<Item[] | null>(null);
  const [more, setMore] = useState(0);
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState("");
  const [working, setWorking] = useState("");
  const [naming, setNaming] = useState<{ item?: Item; value: string } | null>(null); // new folder, or rename
  const [armed, setArmed] = useState(""); // a delete waiting for the second click
  const picker = useRef<HTMLInputElement>(null);

  const query = (path: string, extra: Record<string, string> = {}) => new URLSearchParams({ root: at.root, path, ...extra }).toString();

  const load = useCallback(async () => {
    const res = await shell(`files?${new URLSearchParams(at)}`, {}, onLocked);
    if (!res?.ok) {
      setItems([]);
      return setError(await reason(res));
    }
    const body = await res.json();
    setItems(body.items);
    setMore(body.more);
  }, [at, onLocked]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reload when the folder changes
    load();
  }, [load]);

  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(""), 4000);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setArmed("");
    addEventListener("keydown", key);
    return () => {
      clearTimeout(timer);
      removeEventListener("keydown", key);
    };
  }, [armed]);

  const go = (root: string, path: string) => {
    setItems(null);
    setError("");
    setNaming(null);
    setArmed("");
    setAt({ root, path });
  };

  async function change(label: string, path: string, init: RequestInit) {
    setWorking(label);
    setError("");
    const res = await shell(path, init, onLocked);
    const problem = res?.ok ? "" : await reason(res);
    await load();
    if (problem) setError(problem);
    setWorking("");
    return !problem;
  }

  const post = (action: string, path: string, name?: string) => change(action, action, { method: "POST", body: JSON.stringify({ root: at.root, path, name }) });

  async function upload(files: FileList | null) {
    for (const f of Array.from(files ?? [])) {
      if (!(await change(`Uploading ${f.name}`, `file?${query(at.path, { name: f.name })}`, { method: "PUT", body: f }))) break;
    }
    if (picker.current) picker.current.value = "";
  }

  async function submitName(e: React.FormEvent) {
    e.preventDefault();
    if (!naming) return;
    const ok = naming.item ? await post("rename", join(at.path, naming.item.name), naming.value) : await post("folder", at.path, naming.value);
    if (ok) setNaming(null);
  }

  function remove(item: Item) {
    if (armed !== item.name) return setArmed(item.name);
    setArmed("");
    post("trash", join(at.path, item.name));
  }

  const crumbs = at.path ? at.path.split("/") : [];
  const shown = items?.filter((i) => hidden || !i.name.startsWith("."));
  const root = ROOTS.find((r) => r.id === at.root)!;

  return (
    <div className="mx-auto flex w-full max-w-5xl min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 lg:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1">
          {ROOTS.map((r) => (
            <button key={r.id} type="button" aria-pressed={r.id === at.root} onClick={() => go(r.id, "")} className={`btn ${r.id === at.root ? "!border-[#4a4b99] !bg-[#202044]" : "text-muted"}`}>
              {r.label}
            </button>
          ))}
        </div>
        <label className="mr-auto flex min-h-[30px] cursor-pointer items-center gap-1.5 px-1 text-xs text-muted pointer-coarse:min-h-11">
          <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
          Show hidden files
        </label>
        <button type="button" disabled={!!working} onClick={() => setNaming({ value: "" })} className="btn">
          <FolderPlus size={14} strokeWidth={1.8} aria-hidden />
          New folder
        </button>
        <button type="button" disabled={!!working} onClick={() => picker.current?.click()} className="btn btn-solid">
          <Upload size={14} strokeWidth={2} aria-hidden />
          Upload
        </button>
        <input ref={picker} type="file" multiple hidden onChange={(e) => upload(e.target.files)} />
      </div>

      <nav aria-label="Folder path" className="flex flex-wrap items-center gap-1 text-muted">
        <button type="button" onClick={() => go(at.root, "")} className="btn !border-transparent">
          {root.label}
        </button>
        {crumbs.map((c, i) => (
          <span key={i} className="flex items-center gap-1">
            <span aria-hidden>/</span>
            <button type="button" onClick={() => go(at.root, crumbs.slice(0, i + 1).join("/"))} className={`btn !border-transparent ${i === crumbs.length - 1 ? "text-ink" : ""}`}>
              {c}
            </button>
          </span>
        ))}
      </nav>

      {error && <p role="alert" className="reveal rounded-lg border border-bad/30 bg-bad-bg px-3 py-2 text-bad">{error}</p>}
      {working.startsWith("Uploading") && (
        <p role="status" className="flex items-center gap-2 text-muted">
          <LoaderCircle size={14} className="animate-spin" aria-hidden />
          {working}
        </p>
      )}

      {naming && (
        <form onSubmit={submitName} className="panel reveal flex flex-wrap items-center gap-2 p-2.5">
          <label className="flex flex-1 items-center gap-2 text-xs whitespace-nowrap text-muted">
            {naming.item ? `Rename ${naming.item.name} to` : "Folder name"}
            <input autoFocus required value={naming.value} onChange={(e) => setNaming({ ...naming, value: e.target.value })} onKeyDown={(e) => e.key === "Escape" && setNaming(null)} className="min-h-[30px] min-w-40 flex-1 rounded-lg border border-edge bg-ground px-2.5 text-[13px] text-ink pointer-coarse:min-h-11" />
          </label>
          <button type="submit" disabled={!!working} className="btn btn-solid">{naming.item ? "Rename" : "Create"}</button>
          <button type="button" onClick={() => setNaming(null)} className="btn">Cancel</button>
        </form>
      )}

      <section aria-label="Files" className="panel overflow-hidden">
        {!shown && <p role="status" className="px-3.5 py-3 text-muted">Reading the folder</p>}
        {shown && !shown.length && !error && <p className="px-3.5 py-3 text-muted">{items?.length ? "Only hidden files here." : "This folder is empty."}</p>}
        <ul>
          {shown?.map((i) => {
            const path = join(at.path, i.name);
            const Icon = i.dir ? Folder : i.link ? Link2 : File;
            return (
              <li key={i.name} className="flex items-center gap-2.5 border-t border-line px-2.5 py-1 first:border-t-0 hover:bg-white/[0.02]">
                <Icon size={15} strokeWidth={1.8} className={`shrink-0 ${i.dir ? "text-accent" : "text-muted"}`} aria-label={i.dir ? "Folder" : i.link ? "Link" : "File"} />
                {i.dir ? (
                  <button type="button" onClick={() => go(at.root, path)} className="min-h-[30px] min-w-0 flex-1 cursor-pointer truncate text-left font-medium hover:underline pointer-coarse:min-h-11">
                    {i.name}
                  </button>
                ) : (
                  <span className="min-w-0 flex-1 truncate" title={i.name}>{i.name}</span>
                )}
                <span className="w-16 shrink-0 text-right text-xs text-muted max-sm:hidden">{i.dir ? "" : bytes(i.size)}</span>
                <span className="w-24 shrink-0 text-right text-xs text-muted max-md:hidden">{when(i.at)}</span>
                <div className="flex shrink-0 gap-1">
                  {!i.dir && (
                    <a href={`/api/shell/file?${query(path)}`} download aria-label={`Download ${i.name}`} title={`Download ${i.name}`} className="btn btn-icon">
                      <Download size={14} strokeWidth={1.8} aria-hidden />
                    </a>
                  )}
                  <button type="button" disabled={!!working} onClick={() => setNaming({ item: i, value: i.name })} aria-label={`Rename ${i.name}`} title={`Rename ${i.name}`} className="btn btn-icon">
                    <Pencil size={14} strokeWidth={1.8} aria-hidden />
                  </button>
                  <button type="button" disabled={!!working} onClick={() => remove(i)} aria-label={armed === i.name ? `Confirm moving ${i.name} to trash` : `Move ${i.name} to trash`} title={`Move ${i.name} to trash`} className={armed === i.name ? "btn btn-armed" : "btn btn-icon"}>
                    <Trash2 size={14} strokeWidth={1.8} aria-hidden />
                    {armed === i.name && <span className="reveal">To trash</span>}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        {more > 0 && <p className="border-t border-line px-3.5 py-2 text-muted">{more} more not shown. Use the terminal for this folder.</p>}
      </section>
      <p className="text-xs text-muted">Home is your user&apos;s folder. Data is /DATA, limited to what your user may open. Deleted items move to .trash in Home.</p>
    </div>
  );
}

export default function FileManager() {
  return <Locked page="/files">{(onLocked) => <Browser onLocked={onLocked} />}</Locked>;
}
