import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useApp } from '../context/App';
import { api, uploadMedia } from '../lib/api';
import { isEmbed, parseVideo } from '../lib/media';
import AdminShell, { Icon } from '../components/AdminShell';
import Modal from '../components/Modal';
import StaffOnly from '../components/StaffOnly';
import { useAccess } from '../lib/access';
import { CategoryCovers } from './AdminMedia';

// Categories ("Taxonomy") and Instagram Reels panels, in the shared admin layout. Authorization is enforced by the API.
function useGate() {
  const { user, authReady } = useApp(); const access = useAccess(user); const here = useLocation().pathname.replace(/\/$/, '');
  if (!authReady) return <div className="page-pad"><p className="muted">Loading…</p></div>;
  if (!user) return <Navigate to="/login" replace />;
  // staff open it only if the owner / an admin has given them this page (Staff dashboard: who sees what)
  if (!['owner', 'admin'].includes(user.role)) { if (!['cashier', 'inventory'].includes(user.role) || (access.loaded && !access.can(here))) return <StaffOnly />; if (!access.loaded) return <div className="page-pad"><p className="muted">Loading…</p></div> }
  return null;
}
const Err = ({ children }) => children ? <p className="dpos-err" role="alert">{children}</p> : null;
const Switch = ({ on, onChange, label }) => <button type="button" role="switch" aria-checked={on} aria-label={label} className={`dpos-switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)} />;

function AddModal({ kind, onClose, onDone }) {
  const [name, setName] = useState(''); const [code, setCode] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState();
  const submit = async e => {
    e.preventDefault(); setBusy(true); setErr();
    try { await api(kind === 'category' ? '/admin/categories' : '/admin/collections', { method: 'POST', body: { name: name.trim(), ...(kind === 'category' ? { code } : {}) } }); onDone(); onClose() }
    catch (x) { setErr(x.issues?.[0]?.message || x.message) } finally { setBusy(false) }
  };
  return (
    <Modal title={kind === 'category' ? 'Add category' : 'Add category'} sub={kind === 'category' ? 'A product category such as Sarees or Blouses' : 'A department / collection shown on the storefront (starts hidden)'} onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: 14 }}>
        {kind === 'category' && <label className="f">Code (optional) <small className="muted">type it in any search to list this category</small><input value={code} maxLength={12} onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} placeholder="e.g. SAR" /></label>}
        <label className="f">Name<input autoFocus required value={name} maxLength={80} onChange={e => setName(e.target.value)} placeholder={kind === 'category' ? 'e.g. Dupattas' : 'e.g. Festive 2026'} /></label>
        <Err>{err}</Err>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}><button type="button" className="dpos-btn ghost" onClick={onClose}>Cancel</button><button className="dpos-btn" disabled={busy || !name.trim()}>{busy ? 'Adding…' : 'Add'}</button></div>
      </form>
    </Modal>
  );
}

// Edit a collection or category: its name, description and which pieces are in it (collections also keep an order).
function PiecesModal({ kind, item, onClose, onDone }) {
  const base = kind === 'collection' ? `/admin/collections/${item.id}` : `/admin/categories/${item.id}`;
  const [name, setName] = useState(item.name); const [desc, setDesc] = useState(item.description || '');
  const [list, setList] = useState(null); const [q, setQ] = useState(''); const [found, setFound] = useState([]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState();
  useEffect(() => { api(`${base}/products`).then(setList).catch(e => setErr(e.message)) }, [base]);
  useEffect(() => { const t = q.trim(); if (!t) { setFound([]); return } const id = setTimeout(() => api(`/admin/products?q=${encodeURIComponent(t)}`).then(d => setFound((Array.isArray(d) ? d : d.items || []).slice(0, 10))).catch(() => api(`/products?q=${encodeURIComponent(t)}&limit=10`).then(d => setFound(d.items)).catch(() => {})), 250); return () => clearTimeout(id) }, [q]);
  const move = (i, d) => { const j = i + d; if (j < 0 || j >= list.length) return; const n = [...list]; [n[i], n[j]] = [n[j], n[i]]; setList(n) };
  const save = async () => {
    setBusy(true); setErr();
    try {
      await api(base, { method: 'PATCH', body: { name: name.trim(), description: desc.trim() } });
      await api(`${base}/products`, { method: 'PUT', body: { slugs: list.map(p => p.slug) } });
      onDone(); onClose();
    } catch (x) { setErr(x.issues?.[0]?.message || x.message) } finally { setBusy(false) }
  };
  const img = p => p.image || p.images?.[0]?.url || p.images?.[0];
  return (
    <Modal wide title={`Edit ${item.name}`} sub={kind === 'collection' ? 'Choose the pieces in this collection and their order' : 'Choose the pieces in this category. A piece has one category: adding it here moves it out of its old one.'} onClose={onClose}
      footer={<><button type="button" className="dpos-btn ghost" onClick={onClose}>Cancel</button><button className="dpos-btn" onClick={save} disabled={busy || !list || !name.trim()}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <div style={{ display: 'grid', gap: 12 }}>
        <label className="f">Name<input value={name} maxLength={80} onChange={e => setName(e.target.value)} /></label>
        <label className="f">Description<input value={desc} maxLength={300} onChange={e => setDesc(e.target.value)} placeholder="Shown under the title on the website" /></label>
        <Err>{err}</Err>
        <b>Pieces ({list ? list.length : '…'})</b>
        {!list ? <p className="dpos-empty">Loading…</p> : !list.length ? <p className="dpos-empty">No pieces yet. Search below to add some.</p> : (
          <ol className="adm-picks" style={{ maxHeight: 320, overflow: 'auto' }}>
            {list.map((p, i) => (
              <li key={p.slug} className="adm-pick">
                <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>{img(p) && <img src={img(p)} alt="" width="36" height="44" style={{ objectFit: 'cover', borderRadius: 6 }} />}<b>{p.name}</b>{p.status && p.status !== 'active' && <small className="muted">({p.status})</small>}</span>
                <span className="adm-pick-act">
                  {kind === 'collection' && <><button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><Icon n="up" size={14} /></button><button type="button" aria-label="Move down" disabled={i === list.length - 1} onClick={() => move(i, 1)}><Icon n="down" size={14} /></button></>}
                  <button type="button" className="danger" onClick={() => setList(list.filter((_, j) => j !== i))}>Remove</button>
                </span>
              </li>))}
          </ol>)}
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search a product to add…" aria-label="Search products to add" />
        <ul className="adm-picks">
          {list && found.filter(p => !list.some(x => x.slug === p.slug)).map(p => (
            <li key={p.slug} className="adm-pick"><b>{p.name}</b><span className="adm-pick-act"><button type="button" onClick={() => { setList([...list, { slug: p.slug, name: p.name, status: p.status, image: img(p) }]); setQ('') }}>Add</button></span></li>))}
        </ul>
      </div>
    </Modal>
  );
}

export function AdminCategories() {
  const gate = useGate(); const { toast, loadCatalog, loadSite } = useApp();
  const [d, setD] = useState(null); const [q, setQ] = useState(''); const [err, setErr] = useState(); const [modal, setModal] = useState(null); const [edit, setEdit] = useState(null);
  const load = () => api('/admin/taxonomy').then(x => { setD(x); setErr() }).catch(e => setErr(e.message));
  useEffect(() => { if (!gate) load() }, [gate]); // eslint-disable-line react-hooks/exhaustive-deps
  const match = n => !q.trim() || n.toLowerCase().includes(q.trim().toLowerCase());
  const cats = useMemo(() => (d?.categories || []).filter(c => match(c.name)), [d, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const cols = useMemo(() => (d?.collections || []).filter(c => match(c.name)), [d, q]); // eslint-disable-line react-hooks/exhaustive-deps
  if (gate) return gate;
  const act = async (fn, msg) => { try { await fn(); if (msg) toast(msg); await load(); loadCatalog?.(); loadSite?.() } catch (e) { setErr(e.message) } };
  return (
    <AdminShell title="Taxonomy" sub="Manage departments and categories" actions={<><input type="search" className="tx-search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search departments or categories…" aria-label="Search" /><button className="dpos-btn" onClick={() => setModal('category')}><Icon n="plus" size={16} />Add category</button></>}>
      <Err>{err}</Err>
      <div className="dpos-tx">
        <div>
          <h2><Icon n="layers" size={20} />Departments</h2>
          {d?.shelves && <>
            <div className="dpos-txc"><div><b>Trending collections</b><small>{d.shelves.trending} products · Featured pieces on the home page · Live on the site</small></div><Link className="dpos-btn ghost sm" to="/admin/trending">Edit pieces</Link></div>
            <div className="dpos-txc"><div><b>Best Sellers</b><small>{d.shelves.best} products · Products marked best seller · Up to 10 · Live on the site</small></div><Link className="dpos-btn ghost sm" to="/admin/billing/inventory">Edit in products</Link></div></>}
        </div>
        <div>
          <h2><Icon n="tag" size={20} />Categories</h2>
          {!d ? <p className="dpos-empty">Loading…</p> : !cats.length ? <p className="dpos-empty">No categories found.</p> : cats.map(c => (
            <div className="dpos-txc" key={c.id}>
              <div><b>{c.name}{c.code && <span className="cat-code">{c.code}</span>}</b><small>Product category · {c.products} products</small></div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <button className="dpos-btn ghost sm" onClick={() => { const v = window.prompt(`Search code for ${c.name} (letters and digits, e.g. SAR). Leave empty to remove it.`, c.code || ''); if (v !== null) act(() => api(`/admin/categories/${c.id}`, { method: 'PATCH', body: { code: v.trim() } }), 'Code saved.') }}>{c.code ? 'Code' : '+ Code'}</button>
                <button className="dpos-btn ghost sm" onClick={() => setEdit({ kind: 'category', item: c })}>Edit pieces</button>
                <Switch on={c.active} label={`${c.name} active`} onChange={on => act(() => api(`/admin/categories/${c.id}`, { method: 'PATCH', body: { active: on } }))} />
                <button className="dpos-trash" aria-label={`Delete ${c.name}`} onClick={() => confirm(`Delete the category “${c.name}”? ${c.products ? `${c.products} product(s) will become uncategorised (they are not deleted).` : ''}`) && act(() => api(`/admin/categories/${c.id}`, { method: 'DELETE' }), 'Category deleted.')}><Icon n="trash" size={18} /></button>
              </div>
            </div>))}
        </div>
      </div>
      <div className="adm" style={{ marginTop: 18 }}><CategoryCovers /></div>
      {edit && <PiecesModal kind={edit.kind} item={edit.item} onClose={() => setEdit(null)} onDone={() => { toast('Saved.'); load(); loadCatalog?.() }} />}
      {modal && <AddModal kind={modal} onClose={() => setModal(null)} onDone={() => { toast(modal === 'category' ? 'Category added.' : 'Category added.'); load(); loadCatalog?.() }} />}
    </AdminShell>
  );
}

// Three reel slots = the first three Instagram posts, which the homepage "Inside the boutique" section plays.
const REEL_MAX = 8, PHOTO_MAX = 8; // kept low: uploads are stored in the database

// Reels & Photo Gallery: up to 8 videos (shown first on the home page) and up to 8 photos (shown after them), each in its own slots.
// The home page shows six of each and a "Load more" button for the rest.
export function AdminReels() {
  const gate = useGate(); const { toast, loadSite } = useApp();
  const [s, setS] = useState(null); const [busy, setBusy] = useState(null); const [err, setErr] = useState(); const input = useRef(); const target = useRef({ kind: 'video', i: 0 });
  const [link, setLink] = useState(''); const [prog, setProg] = useState(null); const [usage, setUsage] = useState(null);
  const loadUsage = () => api('/admin/media/usage').then(setUsage).catch(() => {});
  useEffect(() => { if (!gate) loadUsage() }, [gate]); // eslint-disable-line react-hooks/exhaustive-deps
  const freeUp = async () => {
    if (!confirm('Delete uploaded photos and videos that are no longer used anywhere on the site? This cannot be undone.')) return;
    setBusy('clean'); setErr();
    try { const r = await api('/admin/media/cleanup', { method: 'POST' }); toast(r.deleted ? `Freed ${(r.freedBytes / 1048576).toFixed(1)} MB (${r.deleted} unused file${r.deleted > 1 ? 's' : ''}).` : 'Nothing to free: every file is in use.'); loadUsage() } catch (e) { setErr(e.message) } finally { setBusy(null) }
  };
  useEffect(() => { if (!gate) api('/store').then(setS).catch(e => setErr(e.message)) }, [gate]);
  if (gate) return gate;
  const posts = s?.social?.instagram?.posts || [];
  const lists = { video: posts.filter(p => p.video || p.embed), photo: posts.filter(p => !p.video && !p.embed && p.image) };
  const save = async next => {
    const ig = s.social.instagram;
    const out = await api('/admin/settings/social', { method: 'PUT', body: { ...s.social, instagram: { ...ig, posts: [...next.video, ...next.photo] } } });
    setS(x => ({ ...x, social: out })); loadSite?.();
  };
  const upload = async (kind, i, file) => {
    const isVideo = file.type.startsWith('video/');
    if (kind === 'video' && !isVideo) return setErr('Reels are videos. Add photos in the Photo gallery below.');
    if (kind === 'photo' && isVideo) return setErr('The gallery is for photos (JPEG, PNG or WebP). Add videos in the Reels section above.');
    setBusy(kind + i); setErr();
    try {
      const up = await uploadMedia(file, p => setProg(Math.round(p * 100)));
      const item = kind === 'video' ? { video: up.url, alt: lists.video[i]?.alt || 'Boutique video' } : { image: up.url, alt: lists.photo[i]?.alt || 'Boutique photo' };
      const cur = lists[kind]; const next = i < cur.length ? cur.map((p, n) => n === i ? item : p) : [...cur, item];
      await save({ ...lists, [kind]: next }); toast(i < cur.length ? 'Replaced.' : 'Added.');
    } catch (e) { setErr(e.message) } finally { setBusy(null); setProg(null); loadUsage() }
  };
  const remove = async (kind, i) => { if (!confirm('Remove this from the home page?')) return; setBusy(kind + i); setErr(); try { await save({ ...lists, [kind]: lists[kind].filter((_, n) => n !== i) }); toast('Removed.') } catch (e) { setErr(e.message) } finally { setBusy(null) } };
  const addLink = async () => {
    const url = link.trim(); if (!url) return;
    if (!/^https?:\/\//i.test(url)) return setErr('Paste a full link that starts with https://');
    if (lists.video.length >= REEL_MAX) return setErr(`You already have ${REEL_MAX} reels. Remove one first.`);
    setBusy('link'); setErr();
    try { await save({ ...lists, video: [...lists.video, { video: url, alt: 'Boutique reel' }] }); setLink(''); toast('Reel added.') } catch (e) { setErr(e.message) } finally { setBusy(null) }
  };
  const pick = (kind, i) => { target.current = { kind, i }; input.current.accept = kind === 'video' ? 'video/*' : 'image/jpeg,image/png,image/webp'; input.current.click() };
  const grid = (kind, max, noun) => {
    const cur = lists[kind];
    return (
      <div className="dpos-reels six">
        {Array.from({ length: Math.max(cur.length, Math.min(max, Math.max(6, cur.length + 1))) }, (_, i) => {
          const p = cur[i]; const live = !!p; const canAdd = i <= cur.length; const key = kind + i;
          return (
            <section className="dpos-reel" key={key}>
              <header><span>{noun.toUpperCase()} {i + 1}</span>{live && <span className="dpos-live">LIVE</span>}</header>
              <div className="media">{!s ? 'Loading…' : p?.embed ? <iframe src={p.embed} title={`Reel ${i + 1}`} loading="lazy" scrolling="no" allowFullScreen /> : p?.video ? (isEmbed(p.video) ? <iframe src={parseVideo(p.video).embed.replace('autoplay=1', 'autoplay=0')} title={`Reel ${i + 1}`} allowFullScreen /> : <video src={p.video} muted loop playsInline controls preload="metadata" />) : p?.image ? <img src={p.image} alt={p.alt || `${noun} ${i + 1}`} /> : <span>{canAdd ? `Empty — add a ${noun.toLowerCase()}` : `Fill ${noun.toLowerCase()} ${cur.length + 1} first`}</span>}</div>
              <footer>
                <button className="dpos-btn ghost sm" disabled={busy !== null || !canAdd || !s} onClick={() => pick(kind, i)}>{busy === key ? (prog != null && kind === 'video' ? `Shrinking ${prog}%…` : 'Uploading…') : live ? <><Icon n="refresh" size={14} />Replace</> : <><Icon n="plus" size={14} />Upload</>}</button>
                {live && <a className="dpos-btn ghost sm" href={p.href || p.video || p.image} target="_blank" rel="noopener noreferrer" aria-label="Preview"><Icon n="eye" size={14} /></a>}
                {live && <button className="dpos-trash" aria-label={`Remove ${noun.toLowerCase()}`} disabled={busy !== null} onClick={() => remove(kind, i)}><Icon n="trash" size={18} /></button>}
              </footer>
            </section>);
        })}
      </div>
    );
  };
  return (
    <AdminShell title="Reels & Photo Gallery" sub="Add up to 8 reels (videos) and up to 8 photos. The home page shows 6 of each first, with a View all button for the rest.">
      <Err>{err}</Err>
      <input ref={input} type="file" hidden onChange={e => { const f = e.target.files[0]; e.target.value = ''; if (f) upload(target.current.kind, target.current.i, f) }} />
      {usage && (() => { const pct = Math.min(100, Math.round(usage.usedBytes / usage.limitBytes * 100)); const m = n => (n / 1048576).toFixed(1); return (
        <div className={`rl-store ${pct >= 85 ? 'full' : ''}`}>
          <div className="rl-store-t"><b>Photo &amp; video storage</b><span>{m(usage.usedBytes)} MB of {m(usage.limitBytes)} MB used · videos {m(usage.videoBytes)} MB · photos {m(usage.imageBytes)} MB</span></div>
          <div className="rl-store-bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Storage used"><i style={{ width: pct + '%' }} /></div>
          <div className="rl-store-a"><span className="muted small">{usage.unusedFiles ? `${usage.unusedFiles} old file${usage.unusedFiles > 1 ? 's' : ''} (${m(usage.unusedBytes)} MB) no longer used anywhere.` : 'No unused files.'} New photos are shrunk to about 80 KB and videos to a 20-second clip of about 0.5 to 1 MB.</span>
            <button type="button" className="dpos-btn ghost sm" disabled={busy !== null || !usage.unusedFiles} onClick={freeUp}>{busy === 'clean' ? 'Freeing…' : 'Free up space'}</button></div>
        </div>) })()}
      <div className="rl-head">
      <h2 className="serif adm-h2">Reels <span className="muted small">({lists.video.length} of {REEL_MAX} · upload a video (shrunk to 20 s automatically) or paste a link)</span></h2>
      <div className="dpos-linkrow">
        <input type="url" value={link} onChange={e => setLink(e.target.value)} onKeyDown={e => e.key === 'Enter' && addLink()} placeholder="Paste a reel link: Instagram reel, YouTube or a direct .mp4 link" aria-label="Reel link" />
        <button className="dpos-btn" onClick={addLink} disabled={busy !== null || !s || !link.trim()}>{busy === 'link' ? 'Adding…' : 'Add reel'}</button>
      </div>
      </div>
      {grid('video', REEL_MAX, 'Reel')}
      <h2 className="serif adm-h2" style={{ marginTop: 28 }}>Photo gallery <span className="muted small">({lists.photo.length} of {PHOTO_MAX} · JPEG, PNG or WebP)</span></h2>
      {grid('photo', PHOTO_MAX, 'Photo')}
      <p className="sub">Only what you upload appears on the home page. Old files are cleaned from storage a few minutes after they are replaced.</p>
    </AdminShell>
  );
}
