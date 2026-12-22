// Liga as telas do Jornada ao Supabase: login, dados, capas e notificações.
(() => {
  const C = window.JORNADA || {}, T = "jornada_docs";
  const get = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  if (navigator.serviceWorker) {
    const had = !!navigator.serviceWorker.controller; let novo = false;
    const troca = () => { if (novo && !document.querySelector("dialog[open]") && !document.activeElement?.matches?.("input,textarea,[contenteditable=true]")) { novo = false; location.reload(); } };
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((r) => {
      const ver = () => { if (!document.hidden) { r.update().catch(() => {}); troca(); } };
      document.addEventListener("visibilitychange", ver); setInterval(ver, 60000);
    }).catch(console.error);
    // Versão nova instalada: recarrega sozinho, sem interromper quem está digitando.
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (had) { novo = true; troca(); } });
    navigator.serviceWorker.addEventListener("message", (e) => { if (e.data?.hash) location.hash = e.data.hash; });
  }
  let install = null;
  addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); install = e; app.onchange?.(); });
  addEventListener("appinstalled", () => { install = null; app.onchange?.(); });
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const alone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

  const sb = C.url && C.key ? supabase.createClient(C.url, C.key, { auth: { storageKey: "jornada.auth", persistSession: true, autoRefreshToken: true } }) : null;
  let uid = null;

  /* ---- entrar ---- */
  function screen() {
    return new Promise((done) => {
      const d = document.createElement("div");
      d.id = "entrar";
      d.innerHTML = `<style>#entrar{position:fixed;inset:0;z-index:50;display:grid;place-items:center;padding:24px;background:linear-gradient(160deg,#262a30,#101214)}#entrar form{width:min(360px,100%);display:grid;gap:14px}#entrar img{width:84px;border-radius:20px;margin-bottom:6px}#entrar label{display:grid;gap:6px;font-size:14px;color:var(--mute)}#entrar p{min-height:22px;font-size:15px;color:var(--bad)}</style><form><img src="icon-192.png" alt=""><h1>Jornada</h1><label>E-mail<input id="en-mail" type="email" autocomplete="username" autocapitalize="none" required></label><label>Senha<input id="en-senha" type="password" autocomplete="current-password" required></label><button class="go">Entrar</button><p role="alert"></p></form>`;
      document.body.append(d);
      const f = d.querySelector("form"), p = d.querySelector("p"), b = d.querySelector("button");
      if (!sb) { p.textContent = "Falta rodar o instalador do Jornada no computador."; b.disabled = true; return; }
      f.onsubmit = async (e) => {
        e.preventDefault(); b.disabled = true; p.textContent = "";
        const { data, error } = await sb.auth.signInWithPassword({ email: f.elements[0].value.trim(), password: f.elements[1].value });
        b.disabled = false;
        if (error) { p.textContent = error.status === 400 ? "E-mail ou senha não conferem." : "Não consegui entrar. Confira a internet e tente de novo."; return; }
        d.remove(); done(data.user.id);
      };
    });
  }
  const ready = (async () => {
    if (!sb) return screen();
    const s = (await sb.auth.getSession()).data.session;
    uid = s?.user.id || get("jornada.uid");
    if (!s && navigator.onLine) uid = await screen();
    else if (!uid) uid = await screen();
    put("jornada.uid", uid);
    return uid;
  })();

  /* ---- capas ---- */
  const urls = new Map();
  window.blobUrl = (id) => urls.get(id) || "";
  async function sign(ids) {
    const need = [...new Set(ids)].filter((i) => i && /^[\w-]+$/.test(i) && !urls.has(i));
    if (!need.length) return;
    const { data } = await sb.storage.from("jornada-capas").createSignedUrls(need.map((i) => `${uid}/${i}.jpg`), 604800);
    (data || []).forEach((x, i) => { if (x.signedUrl) urls.set(need[i], x.signedUrl); });
  }
  const assets = {
    async upload(blob) {
      const id = crypto.randomUUID();
      const { error } = await sb.storage.from("jornada-capas").upload(`${uid}/${id}.jpg`, blob, { contentType: blob.type || "image/jpeg" });
      if (error) throw error;
      await sign([id]);
      return { id };
    },
  };

  /* ---- dados: um registro por item, com fila para quando não há internet ---- */
  let docs = new Map(), box = [], cb = null, writes = 0, flushing = null;
  const kC = () => "jornada.docs." + uid, kB = () => "jornada.fila." + uid;
  const keep = () => { put(kC(), [...docs]); put(kB(), box); };
  async function emit() {
    await sign([...docs.values()].map((d) => d.cover)).catch(() => {});
    const L = [...docs];
    cb?.({ metadata: { fromCache: false }, docs: L.map(([id, v]) => ({ id, exists: true, data: () => v })) });
  }
  async function load() {
    for (let round = 0; round < 4; round++) {
      const w = writes, all = [];
      for (let i = 0; ; i += 1000) {
        const { data, error } = await sb.from(T).select("id,data").eq("user_id", uid).order("id").range(i, i + 999);
        if (error) throw error;
        all.push(...data);
        if (data.length < 1000) break;
      }
      if (w !== writes) continue; // algo foi salvo enquanto carregava: lê de novo
      const m = new Map(all.map((r) => [r.id, r.data]));
      for (const b of box) b.data ? m.set(b.id, b.data) : m.delete(b.id);
      const same = JSON.stringify([...m].sort()) === JSON.stringify([...docs].sort());
      docs = m; keep();
      return !same;
    }
  }
  const flush = () => (flushing ||= (async () => {
    await null; // sem isto, com a fila vazia, o fim rodaria antes de guardar a promessa e travaria os envios
    try {
      while (box.length) {
        const b = box[0];
        const r = b.data
          ? await sb.from(T).upsert({ user_id: uid, id: b.id, data: b.data, updated_at: new Date().toISOString() })
          : await sb.from(T).delete().eq("user_id", uid).eq("id", b.id);
        if (r.error) {
          if (!r.status || r.status >= 500 || r.status === 401) return; // sem internet ou fora do ar: fica na fila
          box.shift(); keep(); throw r.error;
        }
        writes++; box.splice(box.indexOf(b), 1); keep();
      }
    } finally { flushing = null; }
  })());
  async function write(id, data) {
    writes++;
    data ? docs.set(id, data) : docs.delete(id);
    const i = box.findIndex((b, n) => b.id === id && !(n === 0 && flushing));
    if (i >= 0) box.splice(i, 1);
    box.push({ id, data }); keep();
    await flush();
    if (box.length && navigator.onLine && !flushing) await flush();
  }
  const refresh = async () => { if (!cb || !uid || document.hidden) return; try { await flush(); if (await load()) await emit(); } catch (e) { console.warn(e); } };
  const last = (p) => p.split("/").pop();
  const db = {
    doc: (p) => ({ set: (v) => write(last(p), JSON.parse(JSON.stringify(v))), delete: () => write(last(p), null) }),
    collection: () => ({
      onSnapshot(f) {
        cb = f;
        docs = new Map(get(kC()) || []); box = get(kB()) || [];
        const wait = () => new Promise((_, no) => setTimeout(() => no(Error("tempo")), docs.size ? 4000 : 15000));
        const first = () => Promise.race([flush().then(load), wait()]).then(emit, (e) => { console.warn(e); if (docs.size) emit(); else setTimeout(first, 5000); }); // sem dados e sem rede: nunca mostra vazio como se fosse verdade
        first();
        document.addEventListener("visibilitychange", refresh); addEventListener("online", refresh); setInterval(refresh, 60000);
      },
    }),
  };

  /* ---- notificações ---- */
  const bytes = (v) => Uint8Array.from(atob(v.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (v.length % 4)) % 4)), (c) => c.charCodeAt(0));
  const sup = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const sub = async () => (await navigator.serviceWorker.ready).pushManager.getSubscription();
  const app = {
    onchange: null,
    canInstall: () => !!install, ios, alone,
    async install() { const p = install; install = null; if (p) { p.prompt(); await p.userChoice.catch(() => {}); } app.onchange?.(); },
    async state() {
      if (ios && !alone()) return "instalar";
      if (!sup()) return "sem";
      if (Notification.permission === "denied") return "negado";
      if (Notification.permission !== "granted") return "off";
      return (await sub()) ? "on" : "off";
    },
    async on() {
      if ((await Notification.requestPermission()) !== "granted") throw Error("A permissão de notificação não foi dada.");
      const reg = await navigator.serviceWorker.ready;
      const s = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(C.vapid) }));
      const j = s.toJSON();
      const { error } = await sb.from("jornada_aparelhos").upsert({ user_id: uid, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth }, { onConflict: "endpoint" });
      if (error) { await s.unsubscribe().catch(() => {}); throw Error("Não consegui registrar este aparelho. Tente de novo."); }
    },
    async off() { const s = await sub(); if (!s) return; await sb.from("jornada_aparelhos").delete().eq("endpoint", s.endpoint); await s.unsubscribe(); },
    async test() { const { data, error } = await sb.functions.invoke("avisos", { body: { teste: true } }); if (error || !data?.enviados) throw Error("O teste não saiu. Desative, ative de novo e tente outra vez."); },
    async logout() {
      if (box.length) await flush().catch(() => {});
      if (box.length) throw Error("Ainda há alterações para enviar. Conecte à internet antes de sair.");
      if (sup()) await app.off().catch(() => {});
      await sb.auth.signOut();
      ["jornada.uid", kC(), kB()].forEach((k) => localStorage.removeItem(k));
      location.reload();
    },
  };
  window.JornadaApp = app;
  window.claude = { use: async (n) => { await ready; return { db, assets, user: { id: async () => uid } }[n] || null; } };
})();
