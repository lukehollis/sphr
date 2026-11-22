"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Camera, Check, ChevronLeft, Footprints, ImageIcon, Info, Minus, Plus, RotateCcw, Tag } from 'lucide-react';
import { toast } from 'sonner';
import SphrApp from './SphrApp';
import SiteHeader from './site/SiteHeader';
import ThemeScope from './ThemeScope';
import TagEditor, { PlacementBanner, type Placing, type TagEditorHandle } from './TagEditor';
import type { NavItem } from './site/Chrome';
import type { SceneListing } from '@/lib/scene-types';
import type { SceneEdits, StartView } from '@/lib/scene-edits';
import { spaceInfoLimits, type SpaceInfo } from '@/lib/space-info';
import type { SpaceTag } from '@/lib/space-tags';
import type { RuntimeCallbacks, RuntimeState } from '@/lib/types';
import type { ViewerSession } from '@/lib/viewer/ViewerSession';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

type Capture = { view: StartView; thumbnail: string };
type Header = { brand: string; home?: string; nav: NavItem[]; account?: string; signOut?: 'account' | 'admin' };
type Tab = 'view' | 'details' | 'tags';
const fields = { description: '', location: '', capturedBy: '', capturedOn: '', contact: '', website: '', credits: '' };
type Fields = typeof fields;
const fieldsOf = (info: SpaceInfo): Fields => ({ description: info.description ?? '', location: info.location ?? '', capturedBy: info.capturedBy ?? '',
  capturedOn: info.capturedOn ?? '', contact: info.contact ?? '', website: info.website ?? '', credits: info.credits ?? '' });

/**
 * The page for editing a space: the space itself filling the workspace, with tabs beside it for
 * its start view and thumbnail, its title and details (where it is, who captured it, whom to
 * contact), and its tags and labels.
 */
export default function SpaceEditor({ scene: initialScene, edits: initialEdits, info: initialInfo, infoRevision, tags: savedTags = null, tagsRevision = 0, header,
  back = { href: '/admin', label: 'Spaces' }, tourHref }: { scene: SceneListing; edits: SceneEdits; info: SpaceInfo; infoRevision: number;
  /** The owner's saved tags (null: the capture's own show). */ tags?: SpaceTag[] | null; tagsRevision?: number;
  header: Header; back?: { href: string; label: string }; tourHref?: string }) {
  const session = useRef<ViewerSession | null>(null);
  const [tab, setTab] = useState<Tab>('view');
  const [scene, setScene] = useState(initialScene);
  const [edits, setEdits] = useState(initialEdits);
  const [title, setTitle] = useState(initialScene.title);
  const [saved, setSaved] = useState({ info: initialInfo, revision: infoRevision });
  const [form, setForm] = useState(() => fieldsOf(initialInfo));
  const [capture, setCapture] = useState<Capture | undefined>();
  const [state, setState] = useState<RuntimeState | null>(null);
  const [ready, setReady] = useState(false);
  const [issue, setIssue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  // Tags: the capture's own, why they can't be edited, where the next click places one, and unsaved changes.
  const [imported, setImported] = useState<SpaceTag[] | null>(null);
  const [tagIssue, setTagIssue] = useState<string | null>(null);
  const [placing, setPlacing] = useState<Placing | null>(null);
  const [tagsDirty, setTagsDirty] = useState(false);
  const tagHandle = useRef<TagEditorHandle | null>(null);
  // Saving must not restart the viewer or discard the camera being edited.
  const [viewerEdits, setViewerEdits] = useState(() => ({ title: initialScene.title, startView: initialEdits.startView }));
  const editor = useMemo(() => ({
    onReady: (runtime: ViewerSession | null, reason: string | null) => { session.current = runtime; setReady(Boolean(runtime)); setIssue(reason); },
    onState: setState,
    onTags: (tags: SpaceTag[], reason: string | null) => { setImported(tags); setTagIssue(reason); },
    // A tag clicked in the space opens it in the Tags tab.
    onTagSelect: ((id) => { if (!id) return; setTab('tags'); tagHandle.current?.select(id); }) as RuntimeCallbacks['onTagSelect'],
    onTagPlace: ((spot, loading) => tagHandle.current?.place(spot, loading)) as RuntimeCallbacks['onTagPlace']
  }), []);
  const detailsDirty = title !== scene.title
    || (Object.keys(fields) as (keyof Fields)[]).some(key => form[key] !== fieldsOf(saved.info)[key]);
  const dirty = Boolean(capture) || detailsDirty || tagsDirty;
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  // The runtime waits for a click while placing; leaving the Tags tab stops it.
  useEffect(() => {
    if (placing) session.current?.startTagPlacement();
    else session.current?.cancelTagPlacement();
  }, [placing]);
  useEffect(() => { if (tab !== 'tags') setPlacing(null); }, [tab]);
  const onPlacing = useCallback((next: Placing | null) => setPlacing(next), []);

  function show(next: Tab) { setTab(next); setError(''); }

  function chooseView() {
    setError('');
    try {
      const selected = session.current?.captureStartView();
      if (!selected) throw new Error('Wait for the viewer to load.');
      setCapture(selected);
      toast('Start view selected', { description: 'Save to publish it and its thumbnail.' });
    } catch (error) { setError((error as Error).message); }
  }

  async function putEdit(body: object) {
    const response = await fetch(`/api/admin/scenes/${scene.sceneId}/edit`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Unable to save. Try again.');
    setScene(result.scene); setEdits(result.edits); setTitle(result.scene.title);
    return result;
  }

  async function saveView(reset = false) {
    setBusy(true); setError('');
    try {
      const result = await putEdit({ title: scene.title, revision: edits.revision, ...(reset ? { capture: null } : capture ? { capture } : {}) });
      setCapture(undefined);
      if (reset) { setViewerEdits({ title: result.scene.title, startView: null }); setReload(value => value + 1); }
      toast.success(reset ? 'Original start view and thumbnail restored' : 'Start view saved');
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }

  async function saveDetails() {
    setBusy(true); setError('');
    try {
      if (title !== scene.title) await putEdit({ title, revision: edits.revision });
      const info = form;
      const response = await fetch(`/api/admin/scenes/${scene.sceneId}/details`, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ info, revision: saved.revision }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to save. Try again.');
      setSaved({ info: result.info, revision: result.revision }); setForm(fieldsOf(result.info));
      toast.success('Details saved', { description: 'Visitors see them under the space’s title.' });
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }

  const set = (key: keyof Fields) => (event: { target: { value: string } }) => setForm(current => ({ ...current, [key]: event.target.value }));
  const canCapture = ready && !busy && !issue && state?.loading.ready && !state.navigating && state.viewMode === 'FPV';

  return <div className="dark fixed inset-0 flex flex-col bg-background text-foreground">
    <ThemeScope theme="dark" />
    <SiteHeader {...header} upload={false} />
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <section aria-label="The space" className="relative h-[44dvh] [&_.sphr-root]:absolute min-h-[260px] shrink-0 overflow-hidden bg-black lg:h-auto lg:min-h-0 lg:flex-1">
        <SphrApp key={reload} configUrl={scene.bootstrapUrl} edits={viewerEdits} editor={editor} preview={{ title: scene.title, image: scene.thumbnail }} />
        {placing && <PlacementBanner placing={placing} onCancel={() => setPlacing(null)} />}
        {tab === 'view' && ready && !issue && <div className="viewer-glass absolute right-4 bottom-4 z-25 flex flex-col rounded-xl p-1 animate-in fade-in slide-in-from-right-2 duration-300" aria-label="Zoom">
          <Tooltip><TooltipTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Zoom in" disabled={!canCapture} onClick={() => session.current?.adjustFieldOfView(-5)} className="rounded-lg text-neutral-100 hover:bg-white/10 dark:hover:bg-white/10"><Plus /></Button>
          </TooltipTrigger><TooltipContent side="left">Zoom in</TooltipContent></Tooltip>
          <Tooltip><TooltipTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Zoom out" disabled={!canCapture} onClick={() => session.current?.adjustFieldOfView(5)} className="rounded-lg text-neutral-100 hover:bg-white/10 dark:hover:bg-white/10"><Minus /></Button>
          </TooltipTrigger><TooltipContent side="left">Zoom out</TooltipContent></Tooltip>
        </div>}
        {ready && state?.viewMode === 'ORBIT' && !placing && <div className="viewer-glass absolute bottom-4 left-4 z-25 flex items-center gap-2 rounded-full px-3 py-1.5 text-xs text-neutral-200 animate-in fade-in duration-300">
          <Footprints className="size-3.5" aria-hidden="true" />Double-click a spot to step inside
        </div>}
      </section>

      <aside className="flex min-h-0 flex-1 flex-col border-t bg-background lg:w-[400px] lg:flex-none lg:border-t-0 lg:border-l xl:w-[420px]">
        <div className="border-b px-4 pt-3 pb-3">
          <a href={back.href} className="group -ml-1 inline-flex items-center gap-0.5 rounded-md px-1 text-xs text-muted-foreground transition-colors hover:text-foreground">
            <ChevronLeft className="size-3.5 transition-transform group-hover:-translate-x-0.5" aria-hidden="true" />{back.label}
          </a>
          <div className="mt-1 flex items-start gap-2">
            <h1 className="min-w-0 flex-1 truncate text-lg font-semibold tracking-tight" title={scene.title}>{scene.title}</h1>
            <Tooltip><TooltipTrigger asChild>
              <Button asChild variant="ghost" size="icon-sm" className="shrink-0 text-muted-foreground"><a href={scene.scenePath} target="_blank" rel="noreferrer" aria-label="View space"><ArrowUpRight /></a></Button>
            </TooltipTrigger><TooltipContent>View space</TooltipContent></Tooltip>
          </div>
          <Button asChild variant="outline" size="sm" className="group/tour mt-2 w-full justify-between">
            <a href={tourHref ?? `/admin/scenes/${scene.sceneId}/tour`}>Make a tour or scavenger hunt<ArrowUpRight className="transition-transform group-hover/tour:-translate-y-0.5 group-hover/tour:translate-x-0.5" aria-hidden="true" /></a>
          </Button>
        </div>

        <Tabs value={tab} onValueChange={(value) => show(value as Tab)} className="flex min-h-0 flex-1 flex-col gap-0">
          <div className="px-4 pt-3">
            <TabsList className="grid w-full grid-cols-3" aria-label="Edit">
              <TabsTrigger value="view" className="gap-1.5"><Camera aria-hidden="true" />Start view</TabsTrigger>
              <TabsTrigger value="details" className="gap-1.5"><Info aria-hidden="true" />Details</TabsTrigger>
              <TabsTrigger value="tags" className="gap-1.5"><Tag aria-hidden="true" />Tags
                {tagsDirty && <span aria-label="unsaved" className="size-1.5 rounded-full bg-amber-400 animate-in zoom-in" />}
              </TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="view" className="thin-scroll min-h-0 flex-1 overflow-y-auto px-4 py-4 animate-in fade-in duration-200">
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">Move to where visitors should arrive, look around and zoom, then use the current view. It also becomes the thumbnail.</p>
              {!issue && state?.viewMode === 'ORBIT' && <Alert><AlertDescription>Double-click a location to go back inside before capturing.</AlertDescription></Alert>}
              {issue && <Alert className="border-amber-500/30 bg-amber-500/10" role="status"><AlertDescription className="text-amber-100">{issue}</AlertDescription></Alert>}
              <figure className="group/thumb overflow-hidden rounded-xl border bg-muted">
                <div className="relative aspect-[3/2] overflow-hidden">
                  <img key={capture?.thumbnail ?? scene.thumbnail} src={capture?.thumbnail ?? scene.thumbnail} width={960} height={640} alt="Space thumbnail"
                    className="size-full object-cover transition-transform duration-700 animate-in fade-in group-hover/thumb:scale-[1.03]" />
                  {capture && <Badge className="absolute top-2 left-2 bg-amber-400 text-neutral-950 animate-in zoom-in-90">Not saved yet</Badge>}
                </div>
                <figcaption className="flex items-center gap-1.5 px-3 py-2 text-xs text-muted-foreground"><ImageIcon className="size-3.5" aria-hidden="true" />{capture ? 'Selected start view' : 'Current thumbnail'}</figcaption>
              </figure>
              <div className="grid gap-2">
                <Button variant="outline" onClick={chooseView} disabled={!canCapture} className="group/cam"><Camera className="transition-transform group-hover/cam:scale-110" />Use current view</Button>
                <Button disabled={busy || !capture} onClick={() => void saveView()}>{busy ? <><Spinner />Saving…</> : <><Check />Save start view</>}</Button>
              </div>
              {edits.startView && <AlertDialog>
                <AlertDialogTrigger asChild><Button variant="link" size="sm" disabled={busy || Boolean(capture)} className="h-auto px-0 text-muted-foreground"><RotateCcw />Restore the original start view and thumbnail</Button></AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Restore the original start view?</AlertDialogTitle>
                    <AlertDialogDescription>Visitors will arrive where the capture began, and its first thumbnail comes back.</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => void saveView(true)}>Restore</AlertDialogAction></AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>}
              {error && tab === 'view' && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
            </div>
          </TabsContent>

          <TabsContent value="details" className="flex min-h-0 flex-1 flex-col animate-in fade-in duration-200">
            <form className="flex min-h-0 flex-1 flex-col" onSubmit={event => { event.preventDefault(); void saveDetails(); }}>
              <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-4 py-4">
                <FieldGroup className="gap-4">
                  <Field><FieldLabel htmlFor="space-title">Title</FieldLabel>
                    <Input id="space-title" value={title} maxLength={200} disabled={busy} onChange={event => setTitle(event.target.value)} aria-invalid={!title.trim() || undefined} /></Field>
                  <Field><FieldLabel htmlFor="space-description">Description</FieldLabel>
                    <Textarea id="space-description" rows={4} value={form.description} maxLength={spaceInfoLimits.description} disabled={busy}
                      placeholder="What the space is and what to look for" onChange={set('description')} /></Field>
                  <Field><FieldLabel htmlFor="space-location">Location</FieldLabel>
                    <Input id="space-location" value={form.location} maxLength={spaceInfoLimits.location} disabled={busy}
                      placeholder="Place, city, country" onChange={set('location')} /></Field>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field><FieldLabel htmlFor="space-captured-by">Captured by</FieldLabel>
                      <Input id="space-captured-by" value={form.capturedBy} maxLength={spaceInfoLimits.capturedBy} disabled={busy}
                        placeholder="Person or studio" onChange={set('capturedBy')} /></Field>
                    <Field><FieldLabel htmlFor="space-captured-on">Captured on</FieldLabel>
                      <Input id="space-captured-on" type="date" value={form.capturedOn} disabled={busy} onChange={set('capturedOn')} className="[color-scheme:dark]" /></Field>
                  </div>
                  <Field><FieldLabel htmlFor="space-contact">Contact</FieldLabel>
                    <Input id="space-contact" value={form.contact} maxLength={spaceInfoLimits.contact} disabled={busy}
                      placeholder="Email or web address for questions" onChange={set('contact')} /></Field>
                  <Field><FieldLabel htmlFor="space-website">Website</FieldLabel>
                    <Input id="space-website" value={form.website} maxLength={spaceInfoLimits.website} disabled={busy} inputMode="url"
                      placeholder="example.com" onChange={set('website')} /></Field>
                  <Field><FieldLabel htmlFor="space-credits">Credits</FieldLabel>
                    <Textarea id="space-credits" rows={2} value={form.credits} maxLength={spaceInfoLimits.credits} disabled={busy}
                      placeholder="Who else to thank, and any license" onChange={set('credits')} /></Field>
                </FieldGroup>
                {error && tab === 'details' && <Alert variant="destructive" role="alert" className="mt-4"><AlertDescription>{error}</AlertDescription></Alert>}
              </div>
              <footer className="flex items-center gap-2 border-t px-4 py-3">
                <span className={cn("mr-auto flex items-center gap-2 text-xs text-muted-foreground transition-opacity", detailsDirty ? "opacity-100" : "opacity-0")} aria-hidden={!detailsDirty}>
                  <span className="size-2 rounded-full bg-amber-400" />Unsaved changes
                </span>
                <Button type="submit" size="sm" disabled={busy || !detailsDirty || !title.trim()} className="min-w-28">{busy ? <><Spinner />Saving…</> : 'Save details'}</Button>
              </footer>
            </form>
          </TabsContent>

          {/* Kept mounted so unsaved tags survive a look at the other tabs. */}
          <TabsContent value="tags" forceMount className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
            <TagEditor sceneId={scene.sceneId} saved={{ tags: savedTags, revision: tagsRevision }} imported={imported} issue={tagIssue}
              session={session.current} ready={ready && Boolean(state?.loading.ready)} placing={placing} onPlacing={onPlacing} handle={tagHandle} onDirty={setTagsDirty} />
          </TabsContent>
        </Tabs>
      </aside>
    </div>
  </div>;
}
