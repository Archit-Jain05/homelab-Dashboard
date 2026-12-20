// Unlocking the terminal and files with this device's fingerprint, face or PIN (WebAuthn). The private key never leaves the
// device's security chip; pi/userd.py keeps the public half. Kept here is only which key to ask for.
const SAVED = "hd-unlock-key";
const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)));
const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

type Saved = { id: string; cred: string };
export function savedKey(): Saved | null {
  try {
    const k = JSON.parse(localStorage.getItem(SAVED) ?? "null");
    return typeof k?.id === "string" && typeof k?.cred === "string" ? k : null;
  } catch {
    return null;
  }
}
export const forgetKey = () => localStorage.removeItem(SAVED);

/** Browsers offer this only on https (the public address) and when the device has a fingerprint reader, face or PIN. */
export const canUseKey = async () => isSecureContext && "PublicKeyCredential" in window && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false));

/** Makes a key on this device. `register` hands its public half to the Pi and returns the number the Pi gave it. */
export async function makeKey(register: (key: { kind: "web"; rp: string; spki: string }) => Promise<string>) {
  const made = (await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: "homelab" },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: "homelab terminal", displayName: "homelab terminal" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }], // Windows Hello may only do the second
      authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" },
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;
  const spki = (made?.response as AuthenticatorAttestationResponse | undefined)?.getPublicKey();
  if (!made || !spki) throw new Error("This device could not make a key");
  const id = await register({ kind: "web", rp: location.hostname, spki: b64(spki) });
  localStorage.setItem(SAVED, JSON.stringify({ id, cred: b64(made.rawId) } satisfies Saved));
}

/** Asks for the fingerprint and returns what the Pi checks. */
export async function signWithKey(key: Saved, challenge: string) {
  const got = (await navigator.credentials.get({
    publicKey: { challenge: bytes(challenge), allowCredentials: [{ type: "public-key", id: bytes(key.cred), transports: ["internal"] }], userVerification: "required", timeout: 60_000 },
  })) as PublicKeyCredential;
  const r = got.response as AuthenticatorAssertionResponse;
  return { key: key.id, challenge, clientData: b64(r.clientDataJSON), authData: b64(r.authenticatorData), signature: b64(r.signature) };
}
