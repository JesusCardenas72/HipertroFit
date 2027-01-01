import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { useStore, DEF, hasData } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { ACCENTS, todayISO, localTZ } from '../lib/format.js'
import { effortOf } from '../lib/history.js'
import { api, webauthnOK, passkeyLogin, passkeyRegister, IS_ANDROID } from '../lib/api.js'
import { pushSupported, enablePush, disablePush, sendTestPush } from '../lib/push.js'
import { wakeLockSupported } from '../lib/wakelock.js'
import { isOn, showModules, shownModules } from '../lib/modules.js'
import { t, LANGS, INSTR_LANGS, EXERCISE_NAME_LANGS } from '../lib/i18n.js'
import { DEMO, REPO } from '../lib/demo.js'
import { MOBILE, shareExport, syncReminder, backupFolderStatus, pickBackupFolder, clearBackupFolder, BACKUPS_KEPT } from '../lib/mobile.js'
import { ConnectSheet } from './MobileOnboarding.jsx'
import { UpdateRow } from '../components/AppUpdate.jsx'
import { loadStarterPlan, confirmSheet, importFromApp, importFromHevy, equipmentProfileSheet } from '../sheets.jsx'
import Icon from '../components/Icon.jsx'
import { Section, Row, SelectRow, Switch, Segmented, Button, TextField } from '../components/ui.jsx'
import { PlatesSettings } from '../components/Plates.jsx'
import { openNutritionSettings } from '../sheets-nutrition.jsx'
import { restSound, exerciseEndSound, progressSound, playProgressSound, customSoundProblem, MAX_SOUND_BYTES, MAX_SOUND_SECONDS } from '../lib/custom-sound.js'
import { playClips, stopClips } from '../lib/sound.js'
import { REST_EX_PRESETS, restExLabel, settingChoice } from '../lib/rest-between.js'
import { DEFAULT_SECONDARY, normalizeSecondaryWeight } from '../lib/muscles.js'
import { validScriptUrl } from '../lib/drive-sync.js'
import { googleDriveSupported, FOLDER_NAME } from '../lib/gdrive.js'
import { backupName } from '../lib/backup-name.js'
import { normalizeVolumeSplit, normalizeVolumeMethod, volumeGroups, PRIORITIES, PRIORITY_TARGET } from '../lib/volume.js'
import { UI_SCALE, DEFAULT_DISPLAY, loadDisplay, saveDisplay, clampScale, dragScale } from '../lib/display.js'

/* A stored sound — the rest-end bell, the exercise-end bells or the "time to progress" celebration —
   or a file from this device (lib/custom-sound.js). The file is checked before it is kept — a clip
   the browser cannot decode, or one long enough to start ringing the moment a rest begins, is
   refused with a toast rather than saved and silent. */
const SOUND_SHEETS = {
  rest: {
    slot: restSound, title: 'Rest-end sound', defaultName: 'Boxing bell', restore: 'Use the default bell',
    restored: 'Default bell restored', note: 'Stored on this device only. Up to {0} seconds — it plays so that it ends exactly when the rest does.',
    preview: () => playClips(true, restSound.clips())
  },
  exercise: {
    slot: exerciseEndSound, title: 'Exercise-end sound', defaultName: 'Bells', restore: 'Use the default bells',
    restored: 'Default bells restored', note: 'Stored on this device only. Up to {0} seconds — it plays after the last set of each exercise or superset, and when a workout is finished early. The rest between exercises starts with it.',
    preview: () => playClips(true, exerciseEndSound.clips())
  },
  progress: {
    slot: progressSound, title: 'Progression sound', defaultName: 'Fanfare', restore: 'Use the default fanfare',
    restored: 'Default fanfare restored', note: 'Stored on this device only. Up to {0} seconds — it plays with the confetti when an exercise is ready to progress.',
    preview: () => playProgressSound(true)
  }
}

function SoundSheet({ kind, onChanged, toast }) {
  const cfg = SOUND_SHEETS[kind]
  const [name, setName] = useState(cfg.slot.name())
  const [busy, setBusy] = useState(false)
  const fileRef = useRef(null)
  // A preview still playing when the sheet closes is cut with it.
  useEffect(() => () => stopClips(), [])
  const problemText = p => ({
    'not-audio': t('That file isn’t an audio file.'),
    'too-big': t('That file is too big — up to {0} MB.', MAX_SOUND_BYTES / 1024 / 1024),
    'too-long': t('That sound is too long — up to {0} seconds.', MAX_SOUND_SECONDS),
  })[p] || t('Couldn’t read that audio file.')
  const pick = async ev => {
    const file = ev.target.files && ev.target.files[0]
    ev.target.value = ''   // picking the same file again must fire change again
    if (!file) return
    setBusy(true)
    try {
      const problem = await customSoundProblem(file)
      if (problem) { toast(problemText(problem)); return }
      stopClips()
      const saved = await cfg.slot.save(file)
      setName(saved); onChanged(saved); toast(t('Sound updated'))
    } catch (e) {
      toast(t('Couldn’t save the sound on this device.'))
    } finally { setBusy(false) }
  }
  const reset = async () => {
    try { stopClips(); await cfg.slot.clear() } catch (e) { toast(t('Couldn’t save the sound on this device.')); return }
    setName(null); onChanged(null); toast(t(cfg.restored))
  }
  return <>
    <h3>{t(cfg.title)}</h3>
    <p className="muted small" style={{ marginTop: -4, marginBottom: 12 }}>
      {t(cfg.note, MAX_SOUND_SECONDS)}
    </p>
    <div className="sect-b">
      <Row icon={kind === 'progress' ? 'sparkles' : 'bell'} iconTint="var(--pink)" title={name || t(cfg.defaultName)} subtitle={t('Tap to preview')}
        onClick={cfg.preview} />
      <Row icon="upload" iconTint="var(--blue)" title={t('Choose audio file')} accessory="chevron"
        onClick={() => { if (!busy) fileRef.current.click() }} />
      {name && <Row icon="reset" iconTint="var(--orange)" title={t(cfg.restore)} onClick={reset} />}
    </div>
    <input ref={fileRef} type="file" accept="audio/*" hidden onChange={pick} />
    <div style={{ height: 8 }} />
  </>
}

/* Settings is a short menu by topic (/settings) and one screen per topic (/settings/<page>). The
   menu is ordered by how often each thing is touched: training first, then the modules, then the
   app itself. A new setting goes on the page of the thing it changes, never loose in the menu. */
const PAGES = {
  account: { title: () => DEMO ? t('Demo') : t('Account'), Page: AccountPage },
  workout: { title: () => t('During a workout'), Page: WorkoutPage },
  rest: { title: () => t('Rest and sounds'), Page: RestPage },
  progression: { title: () => t('Progression and mesocycle'), Page: ProgressionPage },
  volume: { title: () => t('Training volume'), Page: VolumePage },
  equipment: { title: () => t('Equipment and plates'), Page: EquipmentPage },
  appearance: { title: () => t('Appearance'), Page: AppearancePage },
  language: { title: () => t('Language and units'), Page: LanguagePage },
  notifications: { title: () => t('Notifications'), Page: NotificationsPage },
  data: { title: () => t('Data and backups'), Page: DataPage },
}

export default function Settings() {
  const nav = useNavigate()
  const { page } = useParams()
  if (!page) return <SettingsMenu />
  const def = Object.hasOwn(PAGES, page) ? PAGES[page] : null
  if (!def) return <Navigate to="/settings" replace />
  // Back is a step back in the history, so the menu returns where it was left and Android's own
  // back does not walk through the page again. Opened with nothing behind it, it goes to the menu.
  const back = () => window.history.state?.idx > 0 ? nav(-1) : nav('/settings', { replace: true })
  return <div className="narrow">
    <div className="hdr hdr-page">
      <button className="iconbtn" onClick={back} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, marginLeft: 10 }}><h1>{def.title()}</h1></div>
    </div>
    <def.Page />
  </div>
}

/* Which of the two main modules are shown (lib/modules.js): both, or one alone. */
const SHOWN = [
  ['both', 'board', 'var(--acc)', 'Training and nutrition', 'Everything in the same bar. Exercises opens from Plan.'],
  ['training', 'dumbbell', 'var(--blue)', 'Only training', 'Your plan, workouts and progress, without the food diary.'],
  ['nutrition', 'fork', 'var(--orange)', 'Only nutrition', 'The food diary, with your weight and measurements. No plan or workouts.'],
]
function ShownModules() {
  const shown = useStore(s => shownModules(s.S))
  const { update } = useStore()
  const pick = which => {
    // Its screen would go with the module, and the sets in it could be neither finished nor discarded.
    if (which === 'nutrition' && useStore.getState().S.active) { useUI.getState().toast(t('Finish or discard the workout in progress first')); return }
    update(s => showModules(s, which))
  }
  return SHOWN.map(([which, icon, tint, title, says]) =>
    <button key={which} type="button" className="lrow tap" aria-pressed={shown === which} onClick={() => pick(which)}>
      <span className="lrow-i" style={{ '--tint': tint }}><Icon name={icon} /></span>
      <span className="lrow-m"><span className="lrow-t">{t(title)}</span><span className="lrow-s">{t(says)}</span></span>
      {shown === which && <Icon name="check" className="lrow-k" />}
    </button>)
}

function SettingsMenu() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const user = useStore(s => s.user)
  const driveOn = useStore(s => !!s.drive?.on)
  const { update } = useStore()
  const training = isOn(S, 'training')
  const link = (page, icon, tint, subtitle, title = PAGES[page].title()) =>
    <Row icon={icon} iconTint={tint} title={title} subtitle={subtitle} accessory="chevron" onClick={() => nav('/settings/' + page)} />
  const accountLine = MOBILE
    ? (user ? t('Synced with your HipertroFit server.') : driveOn ? t('Google Drive sync') : t('All data stays on this phone'))
    : DEMO ? t('You’re in the demo')
      : user ? t('Signed in with passkey — data syncs to this profile.') : t('Guest mode — data lives only in this browser.')

  return <div className="narrow">
    <div className="hdr">
      {/* With nutrition alone Settings is a tab of its own: there is no Home to go back to. */}
      {training && <button className="iconbtn" onClick={() => nav('/home')} aria-label={t('Home')}><Icon name="chevronLeft" /></button>}
      <div style={{ flex: 1, marginLeft: training ? 10 : 0 }}><h1>{t('Settings')}</h1></div>
    </div>

    <Section>
      {link('account', 'personCircle', 'var(--grey)', accountLine, user ? user.name : undefined)}
    </Section>

    {training && <Section title={t('Training')}>
      {link('workout', 'figureRun', 'var(--green)', t('Effort per set, animations and screen'))}
      {link('rest', 'timer', 'var(--orange)', t('Rest times, sounds and screen flash'))}
      {link('progression', 'chartLine', 'var(--purple)', t('Target RIR, volume ramp and your feedback'))}
      {link('volume', 'target', 'var(--teal)', t('Sets per muscle group and how they count'))}
      {link('equipment', 'dumbbell', 'var(--blue)', t('Equipment profiles, bar and plates'))}
    </Section>}

    <Section title={t('Modules')} footer={t('What you hide is not deleted: show it again and it is all there.')}>
      <ShownModules />
      {/* The sheet its gear opens in any of its three views (sheets-nutrition.jsx). */}
      {isOn(S, 'nutrition') && <Row icon="gear" iconTint="var(--orange)" title={t('Nutrition settings')} subtitle={t('View, targets, meals, water, mode without figures and guide')}
        accessory="chevron" onClick={openNutritionSettings} />}
      {/* The AI Coach (Plan → Coach): off hides it everywhere and pauses its scheduled reviews;
          nothing it saved is deleted (lib/modules.js). It is part of training. */}
      {training && <Row icon="sparkles" iconTint="var(--green)" title={t('AI Coach')} subtitle={t('Reviews your training and suggests changes. You still say yes or no.')}>
        <Switch checked={isOn(S, 'coach')} onChange={v => update(s => { s.modules = { ...(s.modules || {}), coach: v } })} />
      </Row>}
      {/* On the phone the Coach runs here, with no server: a model on this device (Ollama in
          Termux), on the home network, or a provider with your own key (views/CoachSetup.jsx). */}
      {MOBILE && isOn(S, 'coach') && <Row icon="wrench" iconTint="var(--green)" title={t('Set up the Coach on this phone')}
        accessory="chevron" onClick={() => nav('/coach/setup')} />}
    </Section>

    <Section title={t('App')}>
      {link('appearance', 'moon', 'var(--indigo)', t('Theme, color, size and body diagram'))}
      {link('language', 'globe', 'var(--blue)', (LANGS[S.lang || 'en'] || LANGS.en) + ' · ' + S.unit)}
      {training && (user || MOBILE) && link('notifications', 'bell', 'var(--red)', t('Workout day reminder'))}
      {link('data', 'folder', 'var(--teal)', t('Backups, sync, import and reset'))}
      {MOBILE && <UpdateRow />}
    </Section>

    {/* "Add to Home screen" makes no sense inside the native app */}
    {!MOBILE && <Section title={t('Tip')}>
      <Row icon="lightbulb" iconTint="var(--yellow)"
        title={IS_ANDROID ? t('In Chrome: ⋮ menu → Add to Home screen') : t('In Safari: Share → Add to Home Screen')}
        subtitle={t('to install HipertroFit as a full-screen app.') + ' ' + (user ? t('Your data syncs with your profile — sign in anywhere to see it.') : t('Guest data stays on this device — export a backup now and then!'))} />
    </Section>}

    {/* The version, at the bottom of Settings — which is where the support template has been
        telling people to look for it, and where it was not. On the phone build there is no
        address bar and no about box, so without this there is no way to tell which build you
        are running, or whether an update actually installed. */}
    <div className="dim small" style={{ textAlign: 'center', marginTop: 4, lineHeight: 1.6 }}>
      HipertroFit v{__APP_VERSION__} · {t('free & open source (AGPL v3)')}<br />
      <a href="https://gitlab.com/DuarteSantos8/opengym" target="_blank" rel="noopener">source code</a> · exercise data: hasaneyldrm/exercises-dataset (MIT)<br />
      exercise images and animations © <a href="https://gymvisual.com/" target="_blank" rel="noopener">Gym visual</a>
    </div>
  </div>
}

/* ---------- account (demo and mobile builds have nothing to sign in to) ---------- */
function AccountPage() {
  const nav = useNavigate()
  const user = useStore(s => s.user)
  const driveOn = useStore(s => !!s.drive?.on)
  const { setUser, pullState, pushState, signOut, signOutAll, resetDemo, disconnectServer } = useStore()
  const toast = useUI(s => s.toast)
  const signInHere = async () => {
    try { const u = await passkeyLogin(); setUser(u); await pullState(); toast(t('Welcome back, {0}', u.name)) }
    catch (e) { if (e.name !== 'NotAllowedError' && e.name !== 'AbortError') toast(e.message || t('Sign-in failed')) }
  }
  const registerHere = () => useUI.getState().openSheet(close => <RegisterInline close={close} setUser={setUser} pushState={pushState} pullState={pullState} toast={toast} />)
  // Ends the profile's sessions on every device — this one included, so on success it lands in
  // the same place as the plain sign-out above (home, local data cleared). On failure nothing
  // local is touched: still signed in here, and say so rather than leaving a half-signed-out app.
  const signOutEverywhere = () => confirmSheet({
    title: t('Sign out everywhere?'),
    message: t('Signs this profile out on every device, including this one. Your passkeys keep working — sign in with them again anytime.'),
    confirmText: t('Sign out everywhere'), danger: true,
    onConfirm: async () => {
      try { await signOutAll(); nav('/home'); toast(t('Signed out on all devices')) }
      catch (e) { toast(t('Could not sign out everywhere — you are still signed in.')) }
    },
  })

  return <>
    <Section>
      {MOBILE ? (user ? <>
        <Row icon="personCircle" iconTint="var(--grey)" title={user.name} subtitle={t('Synced with your HipertroFit server.')} />
        {user.admin && <Row icon="wrench" iconTint="var(--indigo)" title={t('Admin dashboard')} accessory="chevron" onClick={() => nav('/admin')} />}
        <Row icon="signOut" iconTint="var(--red)" title={t('Disconnect')} danger onClick={() => confirmSheet({
          title: t('Disconnect from your server?'),
          message: t('Your data is synced to your server first, then this device switches back to local-only.'),
          confirmText: t('Disconnect'), danger: true,
          onConfirm: async () => { await disconnectServer(); nav('/home'); toast(t('Disconnected — back to local-only')) },
        })} />
      </> : <>
        {driveOn
          ? <Row icon="globe" iconTint="var(--green)" title={t('Google Drive sync')} accessory="chevron" onClick={() => nav('/settings/data')} />
          : <Row icon="lock" iconTint="var(--acc)" title={t('All data stays on this phone')} subtitle={t('No account, no cloud — back it up anytime under Data and backups.')} />}
        <Row icon="link" iconTint="var(--indigo)" title={t('Connect to my server')} subtitle={t('Sync this device to your own self-hosted HipertroFit instead.')} accessory="chevron"
          onClick={() => useUI.getState().openSheet(close => <ConnectSheet close={close} />)} />
      </>) : DEMO ? <>
        <Row icon="sparkles" iconTint="var(--acc)" title={t('You’re in the demo')} subtitle={t('Example data, stored only in this browser — change anything you like.')} />
        <Row icon="reset" iconTint="var(--blue)" title={t('Reset demo data')} accessory="chevron"
          onClick={() => confirmSheet({ title: t('Reset demo data?'), message: t('Puts the example plan, workouts and weigh-ins back the way they started.'), confirmText: t('Reset'), onConfirm: () => { resetDemo(); nav('/home'); toast(t('Demo data reset')) } })} />
        <Row icon="rocket" iconTint="var(--indigo)" title={t('Self-host HipertroFit')} subtitle={t('Passkey sign-in, sync across your devices, your own data.')} accessory="chevron"
          onClick={() => window.open(REPO, '_blank', 'noopener')} />
      </> : user ? <>
        <Row icon="personCircle" iconTint="var(--grey)" title={user.name} subtitle={t('Signed in with passkey — data syncs to this profile.')} />
        {user.admin && <Row icon="wrench" iconTint="var(--indigo)" title={t('Admin dashboard')} accessory="chevron" onClick={() => nav('/admin')} />}
        <Row icon="link" iconTint="var(--blue)" title={t('Pair the mobile app')} subtitle={t('Connect the HipertroFit app on your phone to this account.')} accessory="chevron"
          onClick={() => useUI.getState().openSheet(close => <PairSheet close={close} />)} />
        <Row icon="signOut" iconTint="var(--red)" title={t('Sign out')} danger onClick={() => confirmSheet({ title: t('Sign out?'), message: t('Your data is synced to your profile first, then cleared from this device.'), confirmText: t('Sign out'), danger: true, onConfirm: () => { signOut(); nav('/home') } })} />
        <Row icon="shield" iconTint="var(--red)" title={t('Sign out everywhere')} subtitle={t('Ends this profile’s sessions on all your devices.')} danger onClick={signOutEverywhere} />
      </> : webauthnOK() ? <>
        <Row icon="sparkles" iconTint="var(--acc)" title={t('Create passkey profile')} subtitle={t('Keeps your data safe and separate per person.')} accessory="chevron" onClick={registerHere} />
        <Row icon="person" iconTint="var(--blue)" title={t('Sign in with passkey')} accessory="chevron" onClick={signInHere} />
      </> : (
        <Row icon="lock" iconTint="var(--grey)" title={t('Passkeys not supported in this browser.')} />
      )}
    </Section>
    {!user && !DEMO && !MOBILE && <p className="sect-f" style={{ marginTop: -18, marginBottom: 22 }}>{t('Guest mode — data lives only in this browser.')}</p>}
  </>
}

/* ---------- the set in front of you and its screen ---------- */
function WorkoutPage() {
  const S = useStore(s => s.S)
  const { update } = useStore()
  const wakeOK = wakeLockSupported()
  return <Section footer={wakeOK ? t('The screen stays on while a workout is running, so you don’t have to unlock your phone between sets.') : null}>
    {/* Two names for the same judgement, so the column asks in the scale you already think in.
        The (i) sits before the control — you read it on the way to the choice, not after it. */}
    <Row icon="target" iconTint="var(--purple)" title={t('Effort per set')}>
      <button className="helpbtn" aria-label={t('What are RIR and RPE?')} onClick={effortHelpSheet}><Icon name="info" /></button>
      <Segmented className="seg-inline"
        options={[{ value: 'none', label: t('Off') }, { value: 'rir', label: t('RIR') }, { value: 'rpe', label: t('RPE') }]}
        value={effortOf(S)} onChange={v => update(s => { s.effort = v; delete s.showRir })} />
    </Row>
    {/* 'full'/'mini' is also what the tap-toggle on the workout animation writes; 'off' hides
        workout media entirely (library, detail sheet and picker thumbs are unaffected).
        Legacy/unknown values read as 'full'. */}
    <Row icon="figureRun" iconTint="var(--green)" title={t('Exercise animations')}>
      <Segmented className="seg-inline"
        options={[{ value: 'full', label: t('Full') }, { value: 'mini', label: t('Small') }, { value: 'off', label: t('Hidden') }]}
        value={S.gifSize === 'mini' || S.gifSize === 'off' ? S.gifSize : 'full'}
        onChange={v => update(s => { s.gifSize = v })} />
    </Row>
    {(wakeOK || !MOBILE) && (
      <Row icon="sun" iconTint="var(--yellow)" title={t('Keep screen awake')}
        subtitle={wakeOK ? null : t('Not supported in this browser.')}>
        <Switch checked={wakeOK && S.keepAwake !== false} disabled={!wakeOK}
          onChange={v => update(s => { s.keepAwake = v })} />
      </Row>
    )}
  </Section>
}

/* ---------- the clocks between sets, and what tells you they are over ---------- */
function RestPage() {
  const S = useStore(s => s.S)
  const { update } = useStore()
  const toast = useUI(s => s.toast)
  const [soundName, setSoundName] = useState(restSound.name())
  const [progressName, setProgressName] = useState(progressSound.name())
  const [exEndName, setExEndName] = useState(exerciseEndSound.name())
  useEffect(() => {
    let live = true
    restSound.load().then(n => { if (live) setSoundName(n) })
    progressSound.load().then(n => { if (live) setProgressName(n) })
    exerciseEndSound.load().then(n => { if (live) setExEndName(n) })
    return () => { live = false }
  }, [])

  return <>
    <Section title={t('Rest times')}>
      <SelectRow icon="timer" iconTint="var(--orange)" title={t('Rest timer')}
        value={S.restSec} onChange={v => update(s => { s.restSec = v })}
        options={[{ value: 0, label: t('Off') }, ...[60, 90, 120, 150, 180].map(v => ({ value: v, label: v + 's' }))]} />
      {/* The break after an exercise's last set, before the next exercise. "Same as between
          sets" keeps the old behaviour; a running workout can override this from its own screen. */}
      <SelectRow icon="timer" iconTint="var(--teal)" title={t('Rest between exercises')}
        value={settingChoice(S.restExSec)} onChange={v => update(s => { s.restExSec = v === 'sets' ? null : v })}
        options={[
          { value: 'sets', label: restExLabel('sets', t) },
          { value: 0, label: restExLabel(0, t) },
          ...REST_EX_PRESETS.map(v => ({ value: v, label: restExLabel(v, t) })),
        ]} />
      {/* The break after a warm-up set runs on its own clock, not the rest timer's: a warm-up
          readies you for the work rather than tiring you, so by default there is none. */}
      <SelectRow icon="flame" iconTint="var(--red)" title={t('Warm-up rest')}
        value={S.warmupRestSec || 0} onChange={v => update(s => { s.warmupRestSec = v })}
        options={[0, 15, 30, 45, 60, 90, 120].map(v => ({ value: v, label: v + 's' }))} />
      {/* Default for a rest-pause burst added live on a plain set — a planned exercise's own
          "Rest (s)" (in its Intensifier config) overrides this, same as the main rest timer
          is the fallback whenever an exercise has no progression rule of its own. */}
      <SelectRow icon="bolt" iconTint="var(--acc)" title={t('Rest-pause rest')}
        value={S.restPauseSec} onChange={v => update(s => { s.restPauseSec = v })}
        options={[10, 15, 20, 30].map(v => ({ value: v, label: v + 's' }))} />
    </Section>
    <Section title={t('Sounds and alerts')}>
      <Row icon="bell" iconTint="var(--pink)" title={t('Sounds')}>
        <Switch checked={!!S.sound} onChange={v => update(s => { s.sound = v })} />
      </Row>
      <Row icon="bell" iconTint="var(--purple)" title={t('Rest-end sound')} value={soundName || t('Boxing bell')} accessory="chevron"
        onClick={() => useUI.getState().openSheet(() => <SoundSheet kind="rest" onChanged={setSoundName} toast={toast} />)} />
      <Row icon="bell" iconTint="var(--orange)" title={t('Exercise-end sound')} value={exEndName || t('Bells')} accessory="chevron"
        onClick={() => useUI.getState().openSheet(() => <SoundSheet kind="exercise" onChanged={setExEndName} toast={toast} />)} />
      <Row icon="sparkles" iconTint="var(--green)" title={t('Progression sound')} value={progressName || t('Fanfare')} accessory="chevron"
        onClick={() => useUI.getState().openSheet(() => <SoundSheet kind="progress" onChanged={setProgressName} toast={toast} />)} />
      <Row icon="sun" iconTint="var(--yellow)" title={t('Flash screen when timer ends')}>
        <Switch checked={!!S.timerFlash} onChange={v => update(s => { s.timerFlash = v })} />
      </Row>
    </Section>
  </>
}

/* ---------- what moves the plan from one session and microcycle to the next ---------- */
function ProgressionPage() {
  const S = useStore(s => s.S)
  const { update } = useStore()
  return <Section>
    {/* Pump, workload and soreness per group after each session (lib/muscle-feedback.js). */}
    <Row icon="heart" iconTint="var(--red)" title={t('Ask how each muscle responded')}>
      <Switch checked={S.muscleFeedback !== false} onChange={v => update(s => { s.muscleFeedback = v })} />
    </Row>
    {/* The last session's RIR and ratings speed up, hold or back off the next step of each
        exercise (lib/overload-check.js feelOverloadOn). */}
    <Row icon="rocket" iconTint="var(--green)" title={t('Adjust weight and reps with your feedback and RIR')}>
      <Switch checked={S.feelOverload !== false} onChange={v => update(s => { s.feelOverload = v })} />
    </Row>
    {/* The effort the mesocycle aims at, microcycle by microcycle (lib/mesocycle.js rirGoalOf). */}
    <Row icon="flame" iconTint="var(--orange)" title={t('Target RIR by microcycle')}>
      <Switch checked={S.rirPlan !== false} onChange={v => update(s => { s.rirPlan = v })} />
    </Row>
    {/* One set more per group each microcycle, back to the bottom of the band after the deload
        (lib/muscle-feedback.js rampOn). */}
    <Row icon="chartLine" iconTint="var(--green)" title={t('Volume ramp across the mesocycle')}>
      <Switch checked={S.volumeRamp !== false} onChange={v => update(s => { s.volumeRamp = v })} />
    </Row>
  </Section>
}

function VolumePage() {
  const S = useStore(s => s.S)
  const { update } = useStore()
  return <VolumeCard S={S} update={update} />
}

function EquipmentPage() {
  const S = useStore(s => s.S)
  const { update } = useStore()
  return <>
    <EquipmentCard S={S} update={update} />
    <PlatesSettings S={S} update={update} />
  </>
}

function AppearancePage() {
  const S = useStore(s => s.S)
  const user = useStore(s => s.user)
  const { update } = useStore()
  return <>
    <Section footer={user && !MOBILE ? t('synced with your profile') : undefined}>
      <Row icon="moon" iconTint="var(--indigo)" title={t('Theme')}>
        <Segmented
          className="seg-inline"
          options={[
            { value: 'dark', icon: 'moon', label: t('Dark') },
            { value: 'light', icon: 'sun', label: t('Light') },
            { value: 'system', icon: 'gear', label: t('System') },
          ]}
          value={S.theme || 'dark'}
          onChange={v => update(s => { s.theme = v })}
        />
      </Row>
      <div className="lrow" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 12, paddingTop: 13, paddingBottom: 14 }}>
        <span className="lrow-t">{t('Accent color')}</span>
        <div className="swatches">
          {Object.entries(ACCENTS).map(([k, c]) => (
            <button key={k} className={'swatch' + ((S.accent || 'lime') === k ? ' on' : '')}
              style={{ background: c }} onClick={() => update(s => { s.accent = k })} aria-label={k} />
          ))}
        </div>
      </div>
      {/* Purely how the muscle map is drawn — nothing else in the app reads this. */}
      <Row icon="figureStrength" iconTint="var(--teal)" title={t('Body diagram')}>
        <Segmented
          className="seg-inline"
          options={[{ value: 'male', label: t('Male') }, { value: 'female', label: t('Female') }]}
          value={S.body === 'female' ? 'female' : 'male'}
          onChange={v => update(s => { s.body = v })}
        />
      </Row>
    </Section>
    <DisplaySizeSection />
  </>
}

function LanguagePage() {
  const S = useStore(s => s.S)
  const { update } = useStore()
  // Only offered for a language that actually has a translated exercise-name pack —
  // everywhere else both options would render the identical English name.
  const names = EXERCISE_NAME_LANGS.includes(S.lang || 'en')
  return <>
  <Section footer={names && isOn(S, 'training') ? t('Show the English term next to the translation, or the translation on its own. Any single exercise can also be renamed by hand from its detail page.') : null}>
    <SelectRow
      icon="globe" iconTint="var(--blue)" title={t('Language')}
      value={S.lang || 'en'} onChange={v => update(s => { s.lang = v })}
      options={Object.entries(LANGS).map(([k, name]) => ({
        value: k, label: name,
        subtitle: INSTR_LANGS.includes(k) ? null : t("Exercise instructions aren't available in this language yet — they stay in English."),
      }))}
    />
    {names && isOn(S, 'training') && <Row icon="pencil" iconTint="var(--purple)" title={t('Exercise names')}>
      <Segmented className="seg-inline"
        options={[{ value: 'bilingual', label: t('With English') }, { value: 'local', label: t('Translated only') }]}
        value={S.exNameStyle === 'local' ? 'local' : 'bilingual'} onChange={v => update(s => { s.exNameStyle = v })} />
    </Row>}
  </Section>
  <Section footer={t('Note: switching units only changes the label — logged numbers are not converted.')}>
    <Row icon="scale" iconTint="var(--teal)" title={t('Weight unit')}>
      <Segmented className="seg-inline"
        options={[{ value: 'kg', label: 'kg' }, { value: 'lb', label: 'lb' }]}
        value={S.unit} onChange={v => update(s => { s.unit = v })} />
    </Row>
  </Section>
  </>
}

function NotificationsPage() {
  const S = useStore(s => s.S)
  const user = useStore(s => s.user)
  const { update } = useStore()
  const toast = useUI(s => s.toast)
  // A guest has no server to push from: the menu does not offer this page, and neither does a link.
  if (!user && !MOBILE) return <Navigate to="/settings" replace />
  return <>
    <NotificationsCard S={S} update={update} toast={toast} />
    {MOBILE && <Section>
      {/* The running session in the notification shade (lib/session-notice.js), Android app only. */}
      <Row icon="bell" iconTint="var(--blue)" title={t('Workout in the notification bar')}>
        <Switch checked={S.sessionNotice !== false} onChange={v => update(s => { s.sessionNotice = v })} />
      </Row>
    </Section>}
  </>
}

/* ---------- data: keep it safe, bring things over, wipe it ---------- */
function DataPage() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const { update, replaceState } = useStore()
  const toast = useUI(s => s.toast)
  const driveOn = useStore(s => !!s.drive?.on)
  // Android connects to Google Drive itself, so the old copy-to-a-shared-folder rows go away.
  const [gNative, setGNative] = useState(true)
  useEffect(() => { googleDriveSupported().then(setGNative, () => setGNative(false)) }, [])
  const oldBackup = MOBILE && !driveOn && !gNative
  const fileRef = useRef(null)
  const importRef = useRef(null)
  const doExport = async () => {
    const json = JSON.stringify(S, null, 2)
    // Numbered like the synced copies: one past the newest this device has seen in the Drive folder.
    const name = backupName((useStore.getState().drive?.lastSeq || 0) + 1, todayISO())
    // WKWebView can't download blob URLs — the native build hands the file to the share sheet.
    if (MOBILE) {
      try { await shareExport(json, name); toast(t('Backup exported')) } catch (e) { /* share sheet dismissed */ }
      return
    }
    const blob = new Blob([json], { type: 'application/json' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); URL.revokeObjectURL(a.href)
    toast(t('Backup exported'))
  }
  const doImport = ev => {
    const f = ev.target.files[0]; if (!f) return
    const rd = new FileReader()
    rd.onload = () => {
      try {
        const data = JSON.parse(rd.result)
        if (!data.workouts || !data.routines) throw new Error('not an HipertroFit backup')
        confirmSheet({ title: t('Import backup?'), message: t('This replaces all current data with the backup file.'), confirmText: t('Import'), danger: true, onConfirm: () => { replaceState(Object.assign(JSON.parse(JSON.stringify(DEF)), data), true); toast(t('Backup imported')) } })
      } catch (e) { toast(t('Import failed: {0}', e.message)) }
    }
    rd.readAsText(f)
  }
  return <>
    <DriveSyncSection toast={toast} />
    {/* The arrow points the way the data goes: into the app, or out of it. */}
    <Section title={t('Backup')}>
      <Row icon="upload" iconTint="var(--blue)" title={t('Export backup (JSON)')} accessory="chevron" onClick={doExport} />
      <Row icon="download" iconTint="var(--blue)" title={t('Import backup')} accessory="chevron" onClick={() => fileRef.current.click()} />
      {oldBackup && <Row icon="history" iconTint="var(--blue)" title={t('Auto-backup on changes')}
        subtitle={t('Saves a numbered copy after finishing a workout or editing a routine.') + ' ' + t('Keeps the last {0} copies and deletes older ones.', BACKUPS_KEPT)}>
        <Switch checked={!!S.autoBackup} onChange={v => update(s => { s.autoBackup = v })} />
      </Row>}
      {oldBackup && !!S.autoBackup && <BackupFolderRow toast={toast} />}
    </Section>
    <Section title={t('Add data')}>
      <Row icon="shuffle" iconTint="var(--teal)" title={t('Import from another app')}
        subtitle={t('FitNotes, Strong, Hevy — or body weight from Apple Health')}
        accessory="chevron" onClick={() => importRef.current.click()} />
      {isOn(S, 'training') && <Row icon="key" iconTint="var(--teal)" title={t('Import from Hevy')}
        subtitle={t('Pull your history with a Hevy Pro API key')}
        accessory="chevron" onClick={importFromHevy} />}
      {isOn(S, 'training') && <Row icon="sparkles" iconTint="var(--acc)" title={t('Load starter plan (PPL)')} accessory="chevron" onClick={loadStarterPlan} />}
    </Section>
    <Section>
      <Row icon="trash" iconTint="var(--red)" title={t('Reset everything')} danger onClick={() => confirmSheet({ title: t('Reset everything?'), message: t('Deletes your plan, workouts and body weight on this device. This cannot be undone.'), confirmText: t('Delete everything'), danger: true, onConfirm: () => { replaceState(JSON.parse(JSON.stringify(DEF)), true); nav('/home'); toast(t('All data reset')) } })} />
    </Section>
    <input ref={fileRef} type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={doImport} />
    {/* Reset after reading so picking the same file twice still fires onChange. */}
    <input ref={importRef} type="file" accept=".csv,.xml,text/csv,text/xml" style={{ display: 'none' }}
      onChange={ev => { const f = ev.target.files[0]; if (f) importFromApp(f); ev.target.value = '' }} />
  </>
}

// The whole point is that the two scales are one judgement counted from opposite ends, and a
// paragraph is a bad way to say that — the conversion table shows it in one look. Reading down
// a column is the answer to "what do I put here", so the numbers get their own aligned columns.
const EFFORT_ROWS = [
  ['0', '10', 'Nothing left — went to failure'],
  ['1', '9', 'One more rep in the tank'],
  ['2', '8', 'Two more reps'],
  ['3', '7', 'Three more reps'],
  ['4+', '≤6', 'Easy — warm-up territory'],
]
// RIR 2 / RPE 8: the row a working set usually lands on — the anchor the others are read
// against. Not where the stepper starts; + walks up from the bottom of the scale.
const EFFORT_TYPICAL = 2

function effortHelpSheet() {
  useUI.getState().openSheet(close => <>
    <h3>{t('Effort per set')}</h3>
    <div className="muted small" style={{ lineHeight: 1.5 }}>
      {t('How hard a set was, logged next to weight and reps. Two scales for the same judgement, counted from opposite ends.')}
    </div>
    <div className="efftbl">
      <div className="r hd"><span className="n">{t('RIR')}</span><span className="n">{t('RPE')}</span><span className="f">{t('How it felt')}</span></div>
      {EFFORT_ROWS.map(([rir, rpe, feel], i) => (
        <div key={rir} className={'r' + (i === EFFORT_TYPICAL ? ' on' : '')}>
          <span className="n">{rir}</span><span className="n">{rpe}</span><span className="f">{t(feel)}</span>
        </div>
      ))}
    </div>
    <div className="dim small" style={{ lineHeight: 1.5, display: 'grid', gap: 8 }}>
      <div>{t('RIR counts the reps you left; RPE reads the same effort off a 10-point scale — so RPE ≈ 10 − RIR. Pick the one you already think in.')}</div>
      <div>{t('The highlighted row is where most working sets land. Sets you have already logged keep their own scale, and nothing else reads the value — progression and estimated 1RM are unaffected.')}</div>
    </div>
    <div style={{ height: 8 }} />
  </>)
}

/**
 * Where "Auto-backup on changes" writes. Only shown on Android — see BackupFolderPlugin.java:
 * iOS has no equivalent folder grant, and the copy there stays in Files under the app.
 *
 * Google Drive cannot be picked here, and the subtitle says so rather than letting people hunt
 * for it in the picker: Drive exposes no writable folder to other apps. Pointing this at a
 * folder that an app like Autosync or FolderSync mirrors into Drive is what gets the backups
 * off the phone.
 */
function BackupFolderRow({ toast }) {
  const [st, setSt] = useState(null)   // null until the native side answers
  useEffect(() => { backupFolderStatus().then(setSt) }, [])
  if (!st?.supported) return null

  const choose = async () => {
    const next = await pickBackupFolder()
    setSt(next)
    if (next.folder) toast(t('Backups will be saved to “{0}”', next.folder))
  }
  const forget = () => confirmSheet({
    title: t('Use the default folder again?'),
    message: t('New backups go back to the app’s Documents folder. Copies already in the folder you chose are left alone.'),
    confirmText: t('Use default folder'),
    onConfirm: async () => { setSt(await clearBackupFolder()); toast(t('Backup folder cleared')) },
  })

  return <>
    <Row icon="folder" iconTint="var(--blue)" title={t('Backup folder')}
      subtitle={st.folder
        ? t('Sync this folder to Google Drive with an app like Autosync or FolderSync — Drive itself cannot be picked here.')
        : t('Choose where the copies are written. Google Drive cannot be picked directly; pick a folder a sync app mirrors to Drive.')}
      value={st.folder || t('Documents')} accessory="chevron" onClick={choose} />
    {!!st.folder && <Row icon="reset" iconTint="var(--dim)" title={t('Use default folder')} accessory="chevron" onClick={forget} />}
  </>
}

/* How much a secondary muscle earns per set — the one number behind every decimal on the home
   volume panel. A primary muscle is always a full set; what a supporting muscle is worth is a
   judgement call (0.4 is the common convention, but counting them fully or not at all are both
   defensible), so it is the user's to set. It feeds lib/muscles.js musclesOf, which is also what
   the muscle map and the recovery model read — this moves all three together, by design. */
const SECONDARY_PRESETS = [0, 0.25, 0.33, DEFAULT_SECONDARY, 0.5, 0.75, 1]

function secondaryLabel(v) {
  if (v === 0) return t('Doesn’t count (0)')
  if (v === 1) return t('Counts as a full set (1)')
  return t('{0} of a set', String(v))
}

function VolumeCard({ S, update }) {
  const value = normalizeSecondaryWeight(S.secondaryVolume)
  const split = normalizeVolumeSplit(S.volumeSplit)
  const options = (SECONDARY_PRESETS.includes(value) ? SECONDARY_PRESETS : [...SECONDARY_PRESETS, value].sort((a, b) => a - b))
    .map(v => ({
      value: v,
      label: secondaryLabel(v) + (v === DEFAULT_SECONDARY ? ' · ' + t('default') : ''),
    }))
  const method = normalizeVolumeMethod(S.volumeMethod)
  const groups = volumeGroups(split, method, S.volumePriority)
  const setPriority = (key, p) => update(s => { s.volumePriority = { ...(s.volumePriority || {}), [key]: p } })
  return <>
  <Section
    footer={t('Effective sets are counted per muscle group over the current microcycle, against the target range of the method below. An exercise’s main muscle always scores a full set; this is what its supporting muscles add. Changing it also moves the muscle map and the recovery estimate.')}>
    <SelectRow icon="target" iconTint="var(--teal)" title={t('Secondary muscle value')}
      value={value} onChange={v => update(s => { s.secondaryVolume = v })} options={options} />
    {/* Back and Legs each fold several muscles into one bar; either can be shown as its parts
        instead, independently of the other (lib/volume.js volumeGroups). */}
    <Row icon="target" iconTint="var(--blue)" title={t('Split back')}
      subtitle={t('Upper back, lats and spinal erectors')}>
      <Switch checked={!!split.back} onChange={v => update(s => { s.volumeSplit = { ...normalizeVolumeSplit(s.volumeSplit), back: v } })} />
    </Row>
    <Row icon="target" iconTint="var(--green)" title={t('Split legs')}
      subtitle={t('Glutes, hamstrings, quads and calves')}>
      <Switch checked={!!split.legs} onChange={v => update(s => { s.volumeSplit = { ...normalizeVolumeSplit(s.volumeSplit), legs: v } })} />
    </Row>
  </Section>
  {/* How each group's target range is set (lib/volume.js volumeGroups): the classic volume
      landmarks, shown read-only for reference, or a priority per group. */}
  <Section title={t('Volume target method')}
    footer={method === 'simple'
      ? t('Effective sets per microcycle by priority: low {0}–{1}, medium {2}–{3}, high {4}–{5}.',
        PRIORITY_TARGET.low.min, PRIORITY_TARGET.low.max, PRIORITY_TARGET.medium.min, PRIORITY_TARGET.medium.max, PRIORITY_TARGET.high.min, PRIORITY_TARGET.high.max)
      : t('Target range: minimum effective to maximum adaptive volume, in effective sets per microcycle. Groups without landmarks keep their own range.')}>
    <Row icon="target" iconTint="var(--purple)" title={t('Method')}>
      <Segmented className="seg-inline"
        options={[{ value: 'classic', label: t('Classic') }, { value: 'simple', label: t('Simplified') }]}
        value={method} onChange={v => update(s => { s.volumeMethod = v })} />
    </Row>
    {groups.map(g => method === 'simple'
      ? <Row key={g.key} title={t(g.name)} subtitle={t('{0}–{1} sets', g.target.min, g.target.max)}>
        <Segmented className="seg-inline"
          options={PRIORITIES.map(p => ({ value: p, label: t(PRIORITY_LABEL[p]) }))}
          value={g.priority} onChange={p => setPriority(g.key, p)} />
      </Row>
      : <Row key={g.key} title={t(g.name)} value={t('{0}–{1} sets', g.target.min, g.target.max)}
        subtitle={g.ref
          ? t('Maintenance {0} · max recoverable {1} · {2} days/week · {3} reps', g.ref.mv, g.ref.mrv, g.ref.freq, g.ref.reps)
          : t('No landmarks — own range')} />)}
  </Section>
  </>
}

const PRIORITY_LABEL = { low: 'Low', medium: 'Medium', high: 'High' }

function NotificationsCard({ S, update, toast }) {
  if (MOBILE) return <MobileReminderCard S={S} update={update} toast={toast} />
  return <PushCard S={S} update={update} toast={toast} />
}

// Mobile build: the reminder is a native local notification scheduled on planned weekdays —
// no push server involved. The schedule itself is (re)synced by the store on every persist;
// this card only owns the OS permission prompt when the switch turns on.
function MobileReminderCard({ S, update, toast }) {
  const setReminder = patch => update(s => { s.reminder = { ...(s.reminder || DEF.reminder), ...patch, tz: localTZ() } })
  const toggle = async () => {
    const on = !S.reminder?.on
    if (on) {
      const ok = await syncReminder({ ...S, reminder: { ...(S.reminder || DEF.reminder), on: true } }, true)
      if (!ok) { toast(t('Could not change notification settings')); return }
    }
    setReminder({ on })
  }
  return (
    <Section
      footer={S.reminder?.on ? t('Reminds you at this time on days that have a routine planned.') : null}>
      <Row icon="calendar" iconTint="var(--orange)" title={t('Workout day reminder')}>
        <Switch checked={!!S.reminder?.on} onChange={toggle} />
      </Row>
      {S.reminder?.on && (
        <Row icon="clock" iconTint="var(--purple)" title={t('Reminder time')}>
          <input type="time" className="timef" value={S.reminder?.time || DEF.reminder.time}
            onChange={e => setReminder({ time: e.target.value })} />
        </Row>
      )}
    </Section>
  )
}

function PushCard({ S, update, toast }) {
  const [on, setOn] = useState(false)
  const [busy, setBusy] = useState(false)
  const supported = pushSupported()

  useEffect(() => {
    if (!supported) return
    navigator.serviceWorker.ready.then(reg => reg.pushManager.getSubscription()).then(sub => setOn(!!sub)).catch(() => {})
  }, [supported])

  const toggle = async v => {
    setBusy(true)
    try {
      if (!v) { await disablePush(); setOn(false); toast(t('Notifications off')) }
      else { await enablePush(); setOn(true); toast(t('Notifications on')) }
    } catch (e) { toast(e.message || t('Could not change notification settings')) }
    setBusy(false)
  }
  const test = async () => {
    try { await sendTestPush(); toast(t('Test sent — should arrive any second')) }
    catch (e) { toast(e.message || t('Test failed')) }
  }

  if (!supported) return (
    <Section>
      <Row icon="bellSlash" iconTint="var(--grey)" title={t('Not supported in this browser.')} />
    </Section>
  )

  return <>
    <Section
      footer={on && S.reminder?.on
        ? t("Only sent on days you have a routine planned and haven't logged a workout yet.") +
          (S.reminder?.tz ? ' ' + t('Timezone: {0} (auto-detected, updates if you travel).', S.reminder.tz) : '')
        : null}
    >
      <Row icon="bell" iconTint="var(--red)" title={t('Push notifications')} subtitle={t('Rest-timer alerts, even if HipertroFit is closed.')}>
        <Switch checked={on} disabled={busy} onChange={toggle} />
      </Row>
      {on && (
        <Row icon="calendar" iconTint="var(--orange)" title={t('Workout day reminder')}>
          <Switch checked={!!S.reminder?.on} onChange={() => update(s => { s.reminder = { ...(s.reminder || DEF.reminder), on: !s.reminder?.on, tz: localTZ() } })} />
        </Row>
      )}
      {on && S.reminder?.on && (
        <Row icon="clock" iconTint="var(--purple)" title={t('Reminder time')}>
          <input type="time" className="timef" value={S.reminder?.time || DEF.reminder.time}
            onChange={e => update(s => { s.reminder = { ...(s.reminder || DEF.reminder), time: e.target.value, tz: localTZ() } })} />
        </Row>
      )}
    </Section>
    {on && <div style={{ marginTop: -12, marginBottom: 22 }}><Button size="sm" icon="bell" onClick={test}>{t('Send test notification')}</Button></div>}
  </>
}

// Interface and text size, for this device only (lib/display.js): each tap redraws the app at
// the new size straight away, so the setting is judged on the screen it changes. Dragging across
// the percentage moves it in steps too (lib/display.js dragScale), left smaller, right larger.
function ScaleRow({ icon, title, value, range, onChange }) {
  // The drag is followed on the window: the percentage itself moves as the app resizes, so it
  // can slip out from under the pointer mid-drag.
  const down = e => {
    e.preventDefault()
    const x = e.screenX
    let last = value
    const move = ev => {
      const v = dragScale(value, ev.screenX - x, range)
      if (v !== last) { last = v; onChange(v) }
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }
  return <Row icon={icon} iconTint="var(--blue)" title={title}>
    <span className="scale-ctl">
      <button className="iconbtn" aria-label={t('Smaller')} disabled={value <= range.min}
        onClick={() => onChange(clampScale(value - range.step, range))}><Icon name="minus" /></button>
      <b className="scale-drag" onPointerDown={down}>{value}%</b>
      <button className="iconbtn" aria-label={t('Larger')} disabled={value >= range.max}
        onClick={() => onChange(clampScale(value + range.step, range))}><Icon name="plus" /></button>
    </span>
  </Row>
}

// One size for both: the interface and its text are scaled together by the same percentage.
function DisplaySizeSection() {
  const [d, setD] = useState(loadDisplay)
  const set = v => setD(saveDisplay({ ui: v, text: v }))
  const changed = d.ui !== DEFAULT_DISPLAY.ui || d.text !== DEFAULT_DISPLAY.text
  return <Section footer={t('Make the whole app and its text larger or smaller.') + ' ' + t('Sizes apply to this device only') + '.'}>
    <ScaleRow icon="expand" title={t('Interface and text size')} value={d.ui} range={UI_SCALE} onChange={set} />
    {changed && <Row icon="reset" iconTint="var(--orange)" title={t('Reset')} onClick={() => setD(saveDisplay(DEFAULT_DISPLAY))} />}
  </Section>
}

// Equipment profiles ("Home", "Gym", ...) — each an id/name/eq-list; the active one filters
// the Library, exercise picker, and flags routine entries that need something outside it
// (see lib/equipment.js). Purely local/synced state — no server changes needed.
function EquipmentCard({ S, update }) {
  const profiles = S.equipProfiles || []
  const remove = p => confirmSheet({
    title: t('Delete profile?'), message: t('"{0}" and its equipment list will be removed.', p.name),
    confirmText: t('Delete'), danger: true,
    onConfirm: () => update(s => {
      s.equipProfiles = (s.equipProfiles || []).filter(x => x.id !== p.id)
      if (s.activeEquipId === p.id) s.activeEquipId = (s.equipProfiles[0] && s.equipProfiles[0].id) || null
    }),
  })
  return <Section title={t('Equipment')} footer={t('Filters the exercise library and picker, and flags routine exercises that need something you don’t have in the active profile.')}>
    {profiles.length > 0 && <Row icon="dumbbell" iconTint="var(--acc)" title={t('Filter by equipment')}>
      <Switch checked={!!S.equipFilterOn} onChange={v => update(s => { s.equipFilterOn = v })} />
    </Row>}
    {profiles.length > 0 && <SelectRow icon="list" iconTint="var(--blue)" title={t('Active profile')}
      value={S.activeEquipId || ''} onChange={v => update(s => { s.activeEquipId = v })}
      options={profiles.map(p => ({ value: p.id, label: p.name }))} />}
    {profiles.map(p => (
      <Row key={p.id} icon="dumbbell" iconTint="var(--teal)" title={p.name}
        subtitle={t('{0} equipment types', p.equipment.length)} accessory="chevron"
        onClick={() => equipmentProfileSheet(p)}>
        <button className="iconbtn" aria-label={t('Delete')} onClick={ev => { ev.stopPropagation(); remove(p) }}><Icon name="trash" /></button>
      </Row>
    ))}
    <Row icon="plus" iconTint="var(--acc)" title={t('Add equipment profile')} accessory="chevron" onClick={() => equipmentProfileSheet(null)} />
  </Section>
}

// Lets the mobile app's "connect to my server" mode (lib/remote.js) authenticate without a
// WebAuthn ceremony of its own — the code is minted here, from an already signed-in session,
// and redeemed by the app for a bearer token. See /api/pair/create in api/server.js.
function PairSheet({ close }) {
  const [code, setCode] = useState(null)
  const [err, setErr] = useState(null)
  useEffect(() => { api('/api/pair/create', { method: 'POST', body: '{}' }).then(r => setCode(r.code)).catch(e => setErr(e.message || t('Could not generate a code'))) }, [])
  return <>
    <h3>{t('Pair the mobile app')}</h3>
    <div className="muted small" style={{ marginBottom: 14 }}>
      {t('On the HipertroFit app, choose “Connect to my server”, then enter this address and the code below. It expires in 5 minutes.')}
    </div>
    {err ? <div className="dim small">{err}</div> : (
      <div className="card" style={{ textAlign: 'center', fontSize: 30, fontWeight: 700, letterSpacing: '.16em', padding: '18px 0' }}>
        {code || '········'}
      </div>
    )}
    <div style={{ height: 12 }} />
    <Button onClick={close}>{t('Done')}</Button>
  </>
}

// The same registration as the sign-in screen's, reached from Settings instead. It asks for
// the invite code on the same terms: an invite-only instance rejects a registration without
// one, so a form that cannot collect it is a form that cannot succeed.
function RegisterInline({ close, setUser, pushState, pullState, toast }) {
  const nameRef = useRef(null)
  const [code, setCode] = useState('')
  const [inviteOnly, setInviteOnly] = useState(false)
  useEffect(() => { api('/api/config').then(c => setInviteOnly(!!c.invite_only)).catch(() => {}) }, [])
  const go = async () => {
    const n = (nameRef.current.value || '').trim()
    if (!n) { toast(t('Enter a name')); return }
    if (inviteOnly && !code.trim()) { toast(t('An invite code is required')); return }
    try {
      const u = await passkeyRegister(n, code.trim()); setUser(u); close()
      if (hasData(useStore.getState().S)) { await pushState(); toast(t('Profile created — data moved into it')) }
      else { await pullState(); toast(t('Welcome, {0}', u.name)) }
    } catch (e) { if (e.name !== 'NotAllowedError' && e.name !== 'AbortError') toast(e.message || t('Registration failed')) }
  }
  return <>
    <h3>{t('Create your profile')}</h3>
    <div className="muted small" style={{ marginBottom: 14 }}>{t('Pick a name, then confirm with your device.')}</div>
    <TextField ref={nameRef} placeholder={t('Your name')} maxLength={40} />
    {inviteOnly && <>
      <div style={{ height: 10 }} />
      <input className="input" placeholder={t('Invite code')} maxLength={40} value={code}
        onChange={e => setCode(e.target.value.toUpperCase())} style={{ letterSpacing: '.14em', fontWeight: 600, textAlign: 'center' }} />
      <div className="dim small" style={{ marginTop: 6 }}>{t('This app is invite-only — enter the code you were given.')}</div>
    </>}
    <div style={{ height: 12 }} /><Button variant="primary" onClick={go}>{t('Create passkey')}</Button>
  </>
}

/* Sync through a Google Drive folder (lib/drive-sync.js, docs/DRIVE_SYNC.md): the switch, where
   it stands, and the pairing with the Apps Script the user deployed in their own account. */
function DriveSyncSection({ toast }) {
  const d = useStore(s => s.drive)
  const [busy, setBusy] = useState(false)
  // The Android app signs in to Google itself; the web build goes through the Apps Script.
  const [native, setNative] = useState(null)
  useEffect(() => { googleDriveSupported().then(setNative, () => setNative(false)) }, [])
  if (!d || native === null) return null
  if (native) return <Section title="Google Drive"><GoogleDriveRows d={d} toast={toast} /></Section>
  const configured = !!(d.url && d.hasToken)
  const setup = () => useUI.getState().openSheet(close => <DriveSetupSheet close={close} toast={toast} />)
  const toggle = on => {
    if (on && !configured) { setup(); return }
    useStore.getState().setDriveConfig({ on }).catch(e => toast(t('Drive sync failed: {0}', e.message || e)))
  }
  const now = async () => {
    setBusy(true)
    try { await useStore.getState().driveSyncNow(); toast(t('Synced with Drive')) }
    catch (e) { toast(t('Drive sync failed: {0}', e.message || e)) }
    finally { setBusy(false) }
  }
  const status = d.error ? t('Error: {0}', d.error)
    : d.lastName ? t('Last copy: {0}', d.lastName) + (d.dirty ? ' · ' + t('changes waiting to upload') : '')
      : t('No copy yet')
  return <Section title="Google Drive">
    <Row icon="globe" iconTint="var(--green)" title={t('Sync with Google Drive')}
      subtitle={d.on ? status : t('Uploads a numbered copy after every change and restores the newest one when the app opens, so your phone and tablet stay in step.')}>
      <Switch checked={!!d.on} onChange={toggle} />
    </Row>
    {d.on && <Row icon="reset" iconTint="var(--green)" title={busy ? t('Syncing…') : t('Sync now')} accessory="chevron" onClick={busy ? undefined : now} />}
    <Row icon="key" iconTint="var(--dim)" title={t('Drive sync setup')} value={configured ? t('Configured') : t('Not set')} accessory="chevron" onClick={setup} />
  </Section>
}

// Android: "Connect to Google Drive" opens Google's own account picker and consent screen (Play
// services, GoogleDrivePlugin.java). The copies go to a folder the app makes in My Drive.
function GoogleDriveRows({ d, toast }) {
  const [busy, setBusy] = useState(false)
  const connected = d.on && d.mode === 'google'
  const run = async (fn, ok) => {
    setBusy(true)
    try {
      await fn()
      const e = useStore.getState().drive?.error
      toast(e ? t('Drive sync failed: {0}', e) : ok)
    } catch (e) {
      if (e?.code === 'CANCELLED' || e?.message === 'cancelled') return
      toast(t('Drive sync failed: {0}', e?.message || e))
    } finally { setBusy(false) }
  }
  const connect = () => run(() => useStore.getState().driveConnectGoogle(), t('Connected to Google Drive'))
  const now = () => run(() => useStore.getState().driveSyncNow(), t('Synced with Drive'))
  const disconnect = () => confirmSheet({
    title: t('Disconnect Google Drive?'),
    message: t('This device stops syncing. The “{0}” folder and its copies stay in your Drive.', FOLDER_NAME),
    confirmText: t('Disconnect'),
    onConfirm: () => run(() => useStore.getState().driveDisconnectGoogle(), t('Google Drive disconnected')),
  })
  const status = d.error ? t('Error: {0}', d.error)
    : d.lastName ? t('Last copy: {0}', d.lastName) + (d.dirty ? ' · ' + t('changes waiting to upload') : '')
      : t('No copy yet')
  if (!connected) return <Row icon="globe" iconTint="var(--green)" title={busy ? t('Connecting…') : t('Connect to Google Drive')}
    subtitle={t('Uploads a numbered copy after every change and restores the newest one when the app opens, so your phone and tablet stay in step.') + ' ' + t('Copies go to the “{0}” folder in your Drive.', FOLDER_NAME)}
    accessory="chevron" onClick={busy ? undefined : connect} />
  return <>
    <Row icon="globe" iconTint="var(--green)" title={t('Google Drive sync')} subtitle={status} />
    <Row icon="reset" iconTint="var(--green)" title={busy ? t('Syncing…') : t('Sync now')} accessory="chevron" onClick={busy ? undefined : now} />
    <Row icon="signOut" iconTint="var(--dim)" title={t('Disconnect Google Drive')} accessory="chevron" onClick={disconnect} />
  </>
}

function DriveSetupSheet({ close, toast }) {
  const d = useStore.getState().drive || {}
  const [url, setUrl] = useState(d.url || '')
  const [token, setToken] = useState('')
  const save = async () => {
    if (!validScriptUrl(url)) { toast(t('Paste the web app address that ends in /exec')); return }
    if (!token.trim() && !d.hasToken) { toast(t('Paste the token from the script log')); return }
    close()
    try {
      await useStore.getState().setDriveConfig({ url: url.trim(), token: token.trim() || undefined, on: true })
      const e = useStore.getState().drive?.error
      toast(e ? t('Drive sync failed: {0}', e) : t('Synced with Drive'))
    } catch (e) { toast(t('Drive sync failed: {0}', e.message || e)) }
  }
  return <>
    <h3>{t('Drive sync setup')}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>
      {t('Deploy the HipertroFit script in your Google account (see docs/DRIVE_SYNC.md), then paste its address and the token it printed. The first sync on a device with data merges both sides, so nothing is lost.')}
    </div>
    <TextField placeholder="https://script.google.com/macros/s/…/exec" value={url} onChange={e => setUrl(e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
    <div style={{ height: 10 }} />
    <TextField placeholder={d.hasToken ? t('Token (leave empty to keep the current one)') : t('Token')} value={token} onChange={e => setToken(e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} type="password" />
    <div style={{ height: 12 }} /><Button variant="primary" onClick={save}>{t('Save and sync')}</Button>
  </>
}
