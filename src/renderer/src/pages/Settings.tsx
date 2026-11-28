/** Paramètres : comptes, risque, affichage, tableau de bord, notifications et sons, données, clés API, sauvegarde. */
import { useEffect, useState, type ReactNode } from 'react';
import { Modal, useToast } from '../components/overlays';
import { Button, cx, Icon, IconButton, NumberField, Panel, Segmented } from '../components/ui';
import { client } from '../data/client';
import { DEFAULT_PROFILE, useProfiles, useStore, type AccountProfile } from '../data/store';
import { fmtDay, fmtTime, systemTimeZone, uscToUsd, userTimeZone } from '../lib/format';
import { usePersistent } from '../lib/storage';
import { Background, CustomSounds } from './Alerts';
import { PageHeader } from './PageHeader';

type Section = 'comptes' | 'affichage' | 'alertes' | 'donnees' | 'sauvegarde' | 'maj';
const err = (e: unknown) => String((e as Error).message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

export const DASHBOARD_MODULES = [
  { id: 'kpi', label: 'Indicateurs du compte' }, { id: 'hero', label: 'Cartes Or et Bitcoin' }, { id: 'sessions', label: 'Sessions Forex' },
  { id: 'overview', label: 'Market Overview' }, { id: 'watchlist', label: 'Watchlist' }, { id: 'activity', label: 'Market Activity' }, { id: 'actions', label: 'Quick Actions' },
] as const;
export type DashModule = (typeof DASHBOARD_MODULES)[number]['id'];
export const useDashboardModules = () => usePersistent<Record<DashModule, boolean>>('dashboard-modules',
  { kpi: true, hero: true, sessions: true, overview: true, watchlist: true, activity: true, actions: true });

export function Settings() {
  const [section, setSection] = usePersistent<Section>('settings-section', 'comptes');
  const nav: { id: Section; label: string; icon: string }[] = [
    { id: 'comptes', label: 'Comptes de trading', icon: 'account_balance_wallet' },
    { id: 'affichage', label: 'Affichage', icon: 'palette' },
    { id: 'alertes', label: 'Notifications et sons', icon: 'notifications' },
    { id: 'donnees', label: 'Données et clés API', icon: 'dns' },
    { id: 'sauvegarde', label: 'Sauvegarde et restauration', icon: 'backup' },
    { id: 'maj', label: 'Mises à jour', icon: 'system_update' },
  ];
  return (
    <div className="grid h-full min-h-0 grid-cols-[230px_minmax(0,1fr)] gap-3 p-4">
      <div className="flex flex-col gap-3">
        <PageHeader icon="settings" title="Settings" />
        <nav className="flex flex-col gap-0.5">
          {nav.map((n) => (
            <button key={n.id} onClick={() => setSection(n.id)}
              className={cx('flex h-9 items-center gap-2.5 rounded-md px-3 text-left text-[13px]', section === n.id ? 'bg-ink-800 text-fg' : 'text-fg-muted hover:bg-ink-850')}>
              <Icon name={n.icon} size={18} className={section === n.id ? 'text-accent' : 'text-fg-dim'} />{n.label}
            </button>
          ))}
        </nav>
      </div>
      <div className="min-h-0 overflow-auto">
        {section === 'comptes' && <Accounts />}
        {section === 'affichage' && <Display />}
        {section === 'alertes' && <div className="grid max-w-4xl grid-cols-2 gap-3"><Background /><CustomSounds /></div>}
        {section === 'donnees' && <DataSources />}
        {section === 'sauvegarde' && <BackupSection />}
        {section === 'maj' && <Updates />}
      </div>
    </div>
  );
}

function Row({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[260px_1fr] items-center gap-4 border-b border-ink-700/40 py-3 last:border-0">
      <div><div className="text-[13px]">{label}</div>{hint && <div className="text-[11px] text-fg-dim">{hint}</div>}</div>
      <div>{children}</div>
    </div>
  );
}

function Accounts() {
  const [st, setSt] = useProfiles();
  const active = st.list.find((p) => p.id === st.activeId) ?? st.list[0];
  const upd = (id: string, patch: Partial<AccountProfile>) => setSt((s) => ({ ...s, list: s.list.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
  const add = () => {
    const p: AccountProfile = { ...DEFAULT_PROFILE, id: `acc-${Date.now().toString(36)}`, name: 'Nouveau compte', accountType: 'Standard', currency: 'USD' };
    setSt((s) => ({ activeId: p.id, list: [...s.list, p] }));
  };
  return (
    <div className="grid max-w-5xl grid-cols-[280px_1fr] gap-3">
      <Panel title="Comptes" icon="account_balance_wallet" actions={<IconButton icon="add" title="Ajouter un compte" onClick={add} />}>
        <ul className="p-1.5">
          {st.list.map((p) => (
            <li key={p.id}>
              <button onClick={() => setSt((s) => ({ ...s, activeId: p.id }))}
                className={cx('flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left', p.id === active.id ? 'bg-accent-soft' : 'hover:bg-ink-850')}>
                <Icon name={p.id === active.id ? 'radio_button_checked' : 'radio_button_unchecked'} size={18} className={p.id === active.id ? 'text-accent' : 'text-fg-dim'} />
                <span className="min-w-0 flex-1"><span className="block truncate text-[13px]">{p.name}</span>
                  <span className="text-[11px] text-fg-dim">{p.accountType} · {p.currency} · {p.balance === null ? 'solde à saisir' : `${p.balance.toLocaleString('fr-FR')} ${p.currency}`}</span></span>
              </button>
            </li>
          ))}
        </ul>
        <p className="px-3 pb-3 text-[11px] text-fg-dim">Le compte actif sert au calculateur, aux positions, au journal et au risk manager.</p>
      </Panel>
      <Panel title={`Compte actif : ${active.name}`} icon="edit" bodyClass="px-4"
        actions={st.list.length > 1 && <Button size="sm" variant="danger" icon="delete" onClick={() => setSt((s) => { const list = s.list.filter((p) => p.id !== active.id); return { activeId: list[0].id, list }; })}>Supprimer</Button>}>
        <Row label="Nom"><input value={active.name} maxLength={40} onChange={(e) => upd(active.id, { name: e.target.value })} className="h-9 w-full rounded-md border border-ink-600 bg-ink-850 px-2 text-[13px] outline-none focus:border-accent" /></Row>
        <Row label="Courtier et type de compte">
          <div className="flex gap-2">
            <input value={active.broker} maxLength={30} onChange={(e) => upd(active.id, { broker: e.target.value })} className="h-9 w-40 rounded-md border border-ink-600 bg-ink-850 px-2 text-[13px] outline-none" />
            <select value={active.accountType} onChange={(e) => upd(active.id, { accountType: e.target.value, currency: e.target.value === 'Standard Cent' ? 'USC' : active.currency === 'USC' ? 'USD' : active.currency })}
              className="h-9 flex-1 rounded-md border border-ink-600 bg-ink-850 px-2 text-[13px] outline-none">
              {['Standard Cent', 'Standard', 'Pro', 'Raw Spread', 'Zero', 'Démo'].map((t) => <option key={t}>{t}</option>)}
            </select>
          </div>
        </Row>
        <Row label="Devise du compte" hint="USC = cents de dollar (compte Cent)">
          <Segmented value={active.currency} onChange={(v) => upd(active.id, { currency: v })} options={['USC', 'USD', 'EUR', 'XOF'].map((c) => ({ value: c, label: c }))} />
        </Row>
        <Row label="Solde" hint="Tel qu’affiché dans MT5 — jamais deviné par l’application">
          <div className="w-60"><NumberField label="" value={active.balance} onChange={(v) => upd(active.id, { balance: v })} suffix={active.currency}
            hint={active.currency === 'USC' && active.balance !== null ? uscToUsd(active.balance) : undefined} /></div>
        </Row>
        <Row label="Levier" hint="Pour l’estimation de marge"><div className="w-40"><NumberField label="" value={active.leverage} onChange={(v) => upd(active.id, { leverage: v })} suffix="1:x" /></div></Row>
        <Row label="Limites de risque" hint="Communes à tous les comptes"><span className="text-[12px] text-fg-muted">Page Risk Manager → Limites du plan</span></Row>
      </Panel>
    </div>
  );
}

function Display() {
  const [theme, setTheme] = usePersistent<string>('theme', 'sombre');
  const [zoom, setZoom] = usePersistent<number>('zoom', 1);
  const [tz, setTz] = usePersistent<string>('timezone', '');
  const [mods, setMods] = useDashboardModules();
  const zones = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [systemTimeZone, 'UTC'];
  return (
    <div className="max-w-4xl space-y-3">
      <Panel title="Affichage" icon="palette" bodyClass="px-4">
        <Row label="Thème"><Segmented value={theme} onChange={setTheme} options={[{ value: 'sombre', label: 'Sombre' }, { value: 'clair', label: 'Clair' }]} /></Row>
        <Row label="Taille du texte et de l’interface">
          <Segmented value={String(zoom)} onChange={(v) => setZoom(Number(v))} options={[['0.9', '90 %'], ['1', '100 %'], ['1.1', '110 %'], ['1.25', '125 %']].map(([v, l]) => ({ value: v, label: l }))} />
        </Row>
        <Row label="Fuseau horaire d’affichage" hint={`Windows : ${systemTimeZone}. Actuel : ${userTimeZone}. Redémarrage de l’affichage nécessaire.`}>
          <div className="flex gap-2">
            <select value={tz} onChange={(e) => setTz(e.target.value)} className="h-9 flex-1 rounded-md border border-ink-600 bg-ink-850 px-2 text-[13px] outline-none">
              <option value="">Celui de Windows ({systemTimeZone})</option>
              {zones.map((z) => <option key={z}>{z}</option>)}
            </select>
            <Button size="sm" icon="refresh" disabled={(tz || systemTimeZone) === userTimeZone} onClick={() => location.reload()}>Appliquer</Button>
          </div>
        </Row>
      </Panel>
      <Panel title="Tableau de bord" icon="space_dashboard" bodyClass="grid grid-cols-2 gap-1 p-3">
        {DASHBOARD_MODULES.map((m) => (
          <label key={m.id} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px] hover:bg-ink-850">
            <input type="checkbox" checked={mods[m.id]} onChange={(e) => setMods((x) => ({ ...x, [m.id]: e.target.checked }))} className="accent-[var(--color-accent)]" />{m.label}
          </label>
        ))}
      </Panel>
    </div>
  );
}

function DataSources() {
  const { status, setMode } = useStore();
  const toast = useToast();
  const [keys, setKeys] = useState<{ provider: string; masked: string; updatedAt: number }[]>([]);
  const [prov, setProv] = useState('');
  const [key, setKey] = useState('');
  const [cal, setCal] = useState<Awaited<ReturnType<typeof client.calendar.status>> | null>(null);
  const load = async () => { setKeys(await client.keys.list()); setCal(await client.calendar.status()); };
  useEffect(() => { void load(); }, []);
  const save = async () => {
    try { await client.keys.set(prov.trim().toLowerCase(), key); setKey(''); setProv(''); await load(); toast({ tone: 'success', title: 'Clé enregistrée (chiffrée)' }); }
    catch (e) { toast({ tone: 'error', title: 'Clé non enregistrée', body: err(e) }); }
  };
  return (
    <div className="max-w-4xl space-y-3">
      <Panel title="Fournisseurs de prix" icon="dns" bodyClass="px-4">
        <Row label="Source des prix" hint="Démo : prix générés, signalés partout">
          <Segmented value={status?.mode ?? 'réel'} onChange={(m) => void setMode(m)} options={[{ value: 'réel', label: 'Données réelles' }, { value: 'démo', label: 'Démonstration' }]} />
        </Row>
        {status?.providers.map((p) => (
          <Row key={p.id} label={p.label} hint={p.nature}>
            <div className="text-[12px]"><span className={cx('mr-2 inline-block h-2 w-2 rounded-full', p.state === 'connecté' ? 'bg-up' : p.state === 'indisponible' ? 'bg-down' : 'bg-warn')} />
              {p.state} · {p.detail}{p.error && <div className="text-[11px] text-warn">{p.error}</div>}</div>
          </Row>
        ))}
        <Row label="MetaTrader 5" hint="Prix exacts de votre courtier"><span className="text-[12px] text-fg-muted">Terminal MT5 ouvert et connecté + Python avec <code className="rounded bg-ink-800 px-1">pip install MetaTrader5</code>. Lecture seule : aucun ordre.</span></Row>
        <Row label="Calendrier économique" hint={cal?.source}>
          <span className="text-[12px] text-fg-muted">{cal?.lastFetch ? `Dernière mise à jour ${fmtDay(cal.lastFetch)} ${fmtTime(cal.lastFetch)}` : 'Jamais téléchargé'}{cal?.error && <span className="block text-warn">{cal.error}</span>}</span>
        </Row>
      </Panel>
      <Panel title="Clés API" icon="key" bodyClass="p-4">
        <p className="mb-3 text-[12px] text-fg-muted">Les sources actuelles (MT5, Binance, Yahoo, calendrier) n’en demandent pas. Pour un futur fournisseur, la clé est chiffrée par Windows (DPAPI), jamais affichée en clair ni incluse dans les sauvegardes ou dans GitHub.</p>
        <div className="flex gap-2">
          <input value={prov} onChange={(e) => setProv(e.target.value)} placeholder="fournisseur (ex. twelvedata)" className="h-9 w-56 rounded-md border border-ink-600 bg-ink-850 px-2 text-[12px] outline-none" />
          <input value={key} onChange={(e) => setKey(e.target.value)} type="password" autoComplete="off" placeholder="clé API" className="h-9 flex-1 rounded-md border border-ink-600 bg-ink-850 px-2 text-[12px] outline-none" />
          <Button icon="lock" disabled={!prov || !key} onClick={() => void save()}>Enregistrer</Button>
        </div>
        <ul className="mt-3">
          {keys.map((k) => (
            <li key={k.provider} className="flex items-center gap-3 border-b border-ink-700/40 py-2 text-[12px]">
              <Icon name="key" size={16} className="text-accent" /><span className="w-40 font-medium">{k.provider}</span><span className="num flex-1 text-fg-dim">{k.masked}</span>
              <span className="text-fg-dim">{fmtDay(k.updatedAt)}</span>
              <IconButton icon="delete" title="Supprimer" onClick={() => void client.keys.remove(k.provider).then(load)} />
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}

function Updates() {
  const [s, setS] = useState<Awaited<ReturnType<typeof client.updates.status>> | null>(null);
  useEffect(() => { void client.updates.status().then(setS); return client.updates.onChanged(setS); }, []);
  if (!s) return null;
  const color = s.state === 'à jour' ? 'text-up' : s.state === 'erreur' ? 'text-down' : s.state === 'disponible' || s.state === 'prête' ? 'text-accent' : 'text-fg-muted';
  return (
    <Panel title="Mises à jour" icon="system_update" bodyClass="space-y-3 p-4 text-[13px]" className="max-w-2xl">
      <div className="flex items-baseline gap-3"><span>Version installée</span><b className="num">{s.current}</b>
        <span className={cx('ml-auto text-[12px] font-medium uppercase tracking-wider', color)}>{s.state}</span></div>
      {s.latest && <div>Nouvelle version : <b className="num">{s.latest}</b></div>}
      {s.progress !== null && s.state === 'téléchargement' && <div className="h-2 overflow-hidden rounded-full bg-ink-700"><div className="h-full bg-accent" style={{ width: `${s.progress}%` }} /></div>}
      {s.message && <p className="text-[12px] text-fg-muted">{s.message}</p>}
      {s.notes && <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-md border border-ink-700 bg-ink-850 p-2.5 font-sans text-[12px]">{s.notes}</pre>}
      <div className="flex gap-2">
        <Button icon="refresh" disabled={s.state === 'indisponible' || s.state === 'recherche' || s.state === 'téléchargement'} onClick={() => void client.updates.check().then(setS)}>Rechercher</Button>
        {s.state === 'disponible' && <Button variant="primary" icon="download" onClick={() => void client.updates.download()}>Télécharger</Button>}
        {s.state === 'prête' && <Button variant="primary" icon="restart_alt" onClick={() => void client.updates.install()}>Redémarrer et installer</Button>}
      </div>
      <p className="text-[11px] text-fg-dim">Vérification automatique au démarrage puis toutes les 6 h, sur les versions publiées dans GitHub Releases. Rien n’est téléchargé sans votre accord. Vos données (alertes, journal…) sont conservées lors d’une mise à jour.</p>
    </Panel>
  );
}

function BackupSection() {
  const toast = useToast();
  const [pending, setPending] = useState<{ token: string; summary: string; file: string } | null>(null);
  const uiState = () => Object.fromEntries(Object.keys(localStorage).filter((k) => k.startsWith('tradedesk:')).map((k) => [k, localStorage.getItem(k)!]));
  const exportIt = async () => {
    try { const p = await client.files.exportBackup(uiState()); if (p) toast({ tone: 'success', title: 'Sauvegarde créée', body: p }); }
    catch (e) { toast({ tone: 'error', title: 'Sauvegarde impossible', body: err(e) }); }
  };
  const inspect = async () => {
    try { const r = await client.files.inspectBackup(); if (r) setPending(r); }
    catch (e) { toast({ tone: 'error', title: 'Restauration impossible', body: err(e) }); }
  };
  const restore = async () => {
    if (!pending) return;
    try {
      const r = await client.files.restoreBackup(pending.token);
      Object.keys(localStorage).filter((k) => k.startsWith('tradedesk:')).forEach((k) => localStorage.removeItem(k));
      Object.entries(r.ui).forEach(([k, v]) => localStorage.setItem(k, v));
      toast({ tone: 'success', title: 'Données restaurées', body: `Copie de sécurité de l’ancienne base : ${r.safetyCopy}. Redémarrage…` });
      setTimeout(() => void client.files.relaunch(), 1500);
    } catch (e) { toast({ tone: 'error', title: 'Restauration échouée — aucune donnée modifiée', body: err(e) }); }
    setPending(null);
  };
  return (
    <div className="max-w-3xl space-y-3">
      <Panel title="Sauvegarde" icon="backup" bodyClass="p-4 space-y-3 text-[12px]">
        <p className="text-fg-muted">Un fichier <b>.tdbackup</b> contient : alertes et historique, règles de sessions et d’événements, journal (avec captures), positions, calendrier en cache, comptes, watchlists, tracés, réglages et sons personnels. Les clés API n’y figurent pas.</p>
        <Button variant="primary" icon="save" onClick={() => void exportIt()}>Créer une sauvegarde…</Button>
      </Panel>
      <Panel title="Restauration" icon="settings_backup_restore" bodyClass="p-4 space-y-3 text-[12px]">
        <p className="text-fg-muted">Remplace toutes les données actuelles par celles de la sauvegarde. Une copie de sécurité de la base actuelle est faite automatiquement avant (dossier <code className="rounded bg-ink-800 px-1">backups</code> des données de l’application).</p>
        <Button icon="upload_file" onClick={() => void inspect()}>Choisir une sauvegarde…</Button>
      </Panel>
      <Panel title="Exports CSV" icon="table" bodyClass="p-4 text-[12px] text-fg-muted">Journal et statistiques : boutons « CSV » de la page Trading Journal (séparateur « ; », ouverture directe dans Excel).</Panel>
      <Modal open={pending !== null} onClose={() => setPending(null)} title="Confirmer la restauration" icon="warning" width={520}>
        {pending && (
          <div className="space-y-3 p-4 text-[13px]">
            <p>Fichier : <span className="text-fg-muted">{pending.file}</span></p>
            <p className="rounded-md border border-ink-700 bg-ink-850 p-2.5">{pending.summary}</p>
            <p className="text-warn">Toutes les données actuelles seront remplacées (une copie de sécurité est faite avant). L’application redémarrera.</p>
            <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setPending(null)}>Annuler</Button><Button variant="primary" icon="settings_backup_restore" onClick={() => void restore()}>Restaurer</Button></div>
          </div>
        )}
      </Modal>
    </div>
  );
}
