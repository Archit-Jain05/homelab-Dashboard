"use client";

import dynamic from "next/dynamic";
import Locked from "./Locked";

const Shell = dynamic(() => import("./Shell"), { ssr: false, loading: () => <p className="p-3 text-muted">Loading the terminal</p> });

export default function TerminalView() {
  return <Locked page="/terminal">{(onLocked) => <Shell onLocked={onLocked} />}</Locked>;
}
