'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LANGS, LANGUAGE_NAMES, useLang, type Key, type Lang } from '@/lib/i18n'
import { DISTRICTS, type Band } from '@/lib/maharashtra'
import { speak, stopSpeaking } from '@/lib/speech'
import {
  Activity, AlertTriangle, ArrowLeft, ArrowRight, BarChart3, Bluetooth, Check, ChevronDown,
  Cloud, Database, Download, FileText, HeartPulse, Home, Languages, LineChart, LogOut, MapPin, Menu, Moon, Play, Plus,
  Printer, RefreshCw, Search, Send, Settings, ShieldCheck, Sparkles, Stethoscope, TabletSmartphone, UserRound, Users,
  Wifi, X,
} from 'lucide-react'

type Risk = 'Low' | 'Moderate' | 'High'

type ShapContribution = {
  feature: string
  impact?: string | number
  impact_pct?: number
  value?: number
}

type ScreenResult = {
  screening_id?: number | string | null
  created_at?: string | null
  risk_score: number
  risk_tier: string
  modality?: string
  biomarkers?: Record<string, unknown>
  tracking_meta?: Record<string, unknown>
  shap_contributions?: ShapContribution[]
}

type SavedScreening = {
  id?: number | string
  screening_id?: number | string
  created_at?: string | null
  screening_date?: string | null
  patient_name?: string | null
  age?: number | string | null
  village?: string | null
  district?: string | null
  womac_score?: number | string | null
  risk_score?: number | string | null
  risk_tier?: string | null
}

type Patient = {
  id: string
  name: string
  age: number | null
  sex: string
  phone: string
  village: string
  district: string
  occupation: string
  height: number | null
  weight: number | null
  bmi: number | null
  squatting: Band | ''
  morningStiffness: Band | ''
  previousInjury: 'no' | 'yes' | ''
  womacAnswers: Record<string, number>
  womacRawSum: number
  womacNormalized: number
  score: number
  risk: Risk
  rom: string
  gait: string
  status: 'Saved Offline' | 'Synced' | 'Needs review' | 'Follow-up'
  screeningDate: string
  aiResult: ScreenResult
}

type Referral = Patient & {
  referralStatus: 'Pending' | 'In review' | 'Completed'
  referredOn: string
}

const steps: Key[] = ['stepPatient', 'stepHistory', 'stepPain', 'stepMotion', 'stepAI', 'stepResult', 'stepCarePlan']
const riskClass = (risk: string) => risk === 'High' ? 'risk-high' : risk === 'Moderate' ? 'risk-moderate' : 'risk-low'
const districtAllNames = (id: string) => { const d = DISTRICTS.find((item) => item.id === id); return d ? `${d.name.en} ${d.name.hi} ${d.name.mr}` : id }
const searchText = (x: Patient) => `${x.name} ${x.village} ${districtAllNames(x.district)}`.toLowerCase()
const nameDistrictText = (x: Patient) => `${x.name} ${districtAllNames(x.district)}`.toLowerCase()
const firstName = (value: string) => value.trim().split(' ')[0]

const RISK_COLORS: Record<Risk, { color: string; bg: string; text: string }> = {
  Low: { color: '#10b981', bg: '#10b9811f', text: '#065f46' },
  Moderate: { color: '#f59e0b', bg: '#f59e0b1f', text: '#92400e' },
  High: { color: '#ef4444', bg: '#ef44441f', text: '#991b1b' },
}

const normalizeRisk = (tier: unknown): Risk => {
  const v = String(tier ?? '').toLowerCase()
  if (v.includes('high')) return 'High'
  if (v.includes('mod')) return 'Moderate'
  return 'Low'
}

const humanizeKey = (key: string) =>
  key
    .replaceAll('_', ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, (c) => c.toUpperCase())

const roundNum = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100))

const fmtNumber = (value: unknown, suffix = '', fallback = '—') => {
  if (value == null || value === '') return fallback
  const n = Number(value)
  if (Number.isNaN(n)) return String(value)
  return `${roundNum(n)}${suffix}`
}

type FormatHelpers = {
  t: (key: Key) => string
  tf: (key: Key, vars: Record<string, string | number>) => string
}

const isHeelStrikePeaks = (key: string, value: Record<string, unknown>) => {
  const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '')
  return (
    normalizedKey.includes('heelstrikepeak') ||
    'detected_peaks' in value ||
    'peak_values_g' in value ||
    'peak_indices' in value
  )
}

const formatHumanValue = (
  value: unknown,
  helpers: FormatHelpers,
  key = '',
  depth = 0,
): string => {
  const { t, tf } = helpers
  if (value == null || value === '') return t('naCameraOnly')
  if (typeof value === 'boolean') return value ? t('yesLabel') : t('noLabel')
  if (typeof value === 'number') return Number.isFinite(value) ? roundNum(value) : t('naCameraOnly')
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed === '') return t('naCameraOnly')
    if (depth < 3 && (trimmed.startsWith('{') || trimmed.startsWith('['))) {
      try {
        const parsed: unknown = JSON.parse(trimmed)
        if (typeof parsed === 'object' && parsed !== null) {
          return formatHumanValue(parsed, helpers, key, depth + 1)
        }
      } catch {
        // Not valid JSON; fall through and display trimmed string
      }
    }
    return trimmed
  }

  if (Array.isArray(value)) {
    if (value.length === 0) return t('naCameraOnly')
    const allPrimitive = value.every((item) => item == null || typeof item !== 'object')
    if (allPrimitive) {
      const cleaned = value
        .filter((item) => item != null && item !== '')
        .map((item) => formatHumanValue(item, helpers, key, depth + 1))
      return cleaned.length > 0 ? cleaned.join(', ') : t('naCameraOnly')
    }
    return tf('itemsCount', { n: value.length })
  }

  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>
    if (isHeelStrikePeaks(key, obj)) {
      const count = Number(obj.detected_peaks ?? 0)
      if (!Number.isFinite(count) || count <= 0) {
        return t('detectedZeroCameraOnly')
      }
      const peakVals = Array.isArray(obj.peak_values_g)
        ? obj.peak_values_g
          .map((v) => Number(v))
          .filter((n) => Number.isFinite(n))
          .slice(0, 5)
          .map((n) => `${roundNum(n)}g`)
        : []
      const label = tf('detectedCount', { n: count })
      return peakVals.length > 0 ? `${label} (${peakVals.join(', ')})` : label
    }

    const entries = Object.entries(obj).filter(([, v]) => v != null && v !== '')
    if (entries.length === 0) return t('naCameraOnly')
    if (depth >= 2) return tf('itemsCount', { n: entries.length })

    return entries
      .map(([k, v]) => `${humanizeKey(k)}: ${formatHumanValue(v, helpers, k, depth + 1)}`)
      .join(' · ')
  }

  return String(value)
}

const initialsOf = (name: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '—'
  return parts.slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('')
}

type WomacDomain = 'pain' | 'stiffness' | 'function'
type WomacItem = { id: string; domain: WomacDomain; key: Key }

const WOMAC_QUESTIONS: WomacItem[] = [
  { id: 'p1', domain: 'pain', key: 'womacP1' },
  { id: 'p2', domain: 'pain', key: 'womacP2' },
  { id: 's1', domain: 'stiffness', key: 'womacS1' },
  { id: 's2', domain: 'stiffness', key: 'womacS2' },
  { id: 'f1', domain: 'function', key: 'womacF1' },
  { id: 'f2', domain: 'function', key: 'womacF2' },
  { id: 'f3', domain: 'function', key: 'womacF3' },
  { id: 'f4', domain: 'function', key: 'womacF4' },
]

const WOMAC_SCALE_KEYS: Key[] = ['womacNone', 'mild', 'moderate', 'severe', 'extreme']
const DEFAULT_WOMAC: Record<string, number> = {
  p1: 0, p2: 0, s1: 0, s2: 0, f1: 0, f2: 0, f3: 0, f4: 0,
}

const computeWomacRawSum = (answers: Record<string, number>) =>
  WOMAC_QUESTIONS.reduce((sum, item) => sum + (Number(answers[item.id]) || 0), 0)

const computeWomacNormalized = (answers: Record<string, number>) =>
  Math.round((computeWomacRawSum(answers) / 32) * 96)

const KNOWN_BIOMARKER_KEYS = new Set([
  'Knee_ROM_deg',
  'Peak_Angular_Vel_deg_s',
  'Rotational_Jerk_deg_s3',
  'Heel_Strike_Shock_g',
])

const getBiomarkerEntries = (
  biomarkers: ScreenResult['biomarkers'],
  helpers: FormatHelpers,
): Array<[string, string]> => {
  const { t } = helpers
  const emptyVal = biomarkers ? t('naCameraOnly') : '—'
  const primary: Array<[string, string]> = [
    [t('biomarkerRom'), fmtNumber(biomarkers?.Knee_ROM_deg, '°', emptyVal)],
    [t('biomarkerPeakVel'), fmtNumber(biomarkers?.Peak_Angular_Vel_deg_s, '°/s', emptyVal)],
    [t('biomarkerJerk'), fmtNumber(biomarkers?.Rotational_Jerk_deg_s3, '', emptyVal)],
    [t('biomarkerShock'), fmtNumber(biomarkers?.Heel_Strike_Shock_g, 'g', emptyVal)],
  ]
  if (!biomarkers) return primary
  const extras: Array<[string, string]> = Object.entries(biomarkers)
    .filter(([k]) => !KNOWN_BIOMARKER_KEYS.has(k))
    .map(([k, v]) => [humanizeKey(k), formatHumanValue(v, helpers, k)])
  return [...primary, ...extras]
}

const getTrackingEntries = (
  trackingMeta: ScreenResult['tracking_meta'],
  helpers: FormatHelpers,
): Array<[string, string]> => {
  if (!trackingMeta) return []
  return Object.entries(trackingMeta).map(([k, v]) => [
    humanizeKey(k),
    formatHumanValue(v, helpers, k),
  ])
}

const formatTodayHeader = (lang: Lang) => {
  try {
    return new Intl.DateTimeFormat(`${lang === 'en' ? 'en-IN' : lang === 'hi' ? 'hi-IN' : 'mr-IN'}-u-nu-latn`, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date()).toUpperCase()
  } catch {
    return new Date().toISOString().slice(0, 10)
  }
}

const API_URL = (process.env.NEXT_PUBLIC_API_URL || 'https://arthroflex-api.onrender.com').replace(/\/+$/, '')

const formatRecordDate = (raw: string | null | undefined, dateFn: (iso: string) => string) => {
  if (!raw) return '—'
  const isoMatch = /^(\d{4}-\d{2}-\d{2})/.exec(raw)
  if (isoMatch) {
    try {
      return dateFn(isoMatch[1])
    } catch {
      return isoMatch[1]
    }
  }
  const parsed = new Date(raw)
  if (Number.isNaN(parsed.getTime())) return String(raw)
  return dateFn(parsed.toISOString().slice(0, 10))
}

const getScreeningId = (record: SavedScreening): string => {
  const id = record.screening_id ?? record.id
  return id != null && id !== '' ? `#${id}` : '—'
}

function Brand({ compact = false }: { compact?: boolean }) { const { t } = useLang(); return <div className="brand"><div className="brand-mark"><HeartPulse size={22} /></div><div><strong>ArthroFlex</strong>{!compact && <small>{t('brandSubtitle')}</small>}</div></div> }
function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) { return <section className={`card ${className}`}>{children}</section> }
function Badge({ children, risk }: { children: React.ReactNode; risk?: string }) {
  if (!risk) return <span className="badge">{children}</span>
  const tier = normalizeRisk(risk)
  const palette = RISK_COLORS[tier]
  return (
    <span
      className={`badge ${riskClass(tier)}`}
      style={{
        backgroundColor: palette.bg,
        border: `1px solid ${palette.color}`,
        color: palette.text,
      }}
    >
      <span className="badge-dot" style={{ backgroundColor: palette.color }} />
      {children}
    </span>
  )
}
function RiskGauge({ score, risk }: { score: number; risk: Risk }) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(score) ? score : 0))
  const color = RISK_COLORS[risk].color
  const size = 140
  const stroke = 13
  const radius = (size - stroke) / 2
  const circumference = 2 * Math.PI * radius
  const dashOffset = circumference * (1 - clamped / 100)
  return (
    <div className="risk-gauge" role="img" aria-label={`Risk score ${Math.round(clamped)} out of 100, ${risk} risk`}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={`${color}26`}
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="risk-gauge-center">
        <span style={{ color }}>{Math.round(clamped)}</span>
        <small>/ 100</small>
      </div>
    </div>
  )
}
function Toast({ message }: { message: string }) { return message ? <div className="toast"><Check size={16} /> {message}</div> : null }
function LanguageMenu() { const { lang, setLang, t } = useLang(); return <label className="language-menu"><Languages size={15} aria-hidden="true" /><span className="sr-only">{t('selectLanguage')}</span><select aria-label={t('selectLanguage')} value={lang} onChange={(event) => setLang(event.target.value as Lang)}>{LANGS.map((item) => <option key={item} value={item}>{LANGUAGE_NAMES[item]}</option>)}</select></label> }

export default function Page() {
  const { t } = useLang()
  const [role, setRole] = useState<'field' | 'doctor' | null>(null)
  const [section, setSection] = useState('Overview')
  const [step, setStep] = useState(0)
  const [patients, setPatients] = useState<Patient[]>([])
  const [selected, setSelected] = useState<Patient | null>(null)
  const [reportOpen, setReportOpen] = useState(false)
  const [reportId, setReportId] = useState('')
  const [toast, setToast] = useState('')
  const [syncing, setSyncing] = useState(false)
  const [lastSyncTime, setLastSyncTime] = useState<string>('')
  const [patientName, setPatientName] = useState('')
  const [phone, setPhone] = useState('')
  const [village, setVillage] = useState('')
  const [districtVal, setDistrictVal] = useState('')
  const [height, setHeight] = useState('')
  const [weight, setWeight] = useState('')
  const [age, setAge] = useState('')
  const [sexVal, setSexVal] = useState('')
  const [selectedOccupation, setSelectedOccupation] = useState('')
  const [squatting, setSquatting] = useState<Band | ''>('')
  const [morningStiffness, setMorningStiffness] = useState<Band | ''>('')
  const [previousInjury, setPreviousInjury] = useState<'no' | 'yes' | ''>('')
  const [womacAnswers, setWomacAnswers] = useState<Record<string, number>>(() => ({ ...DEFAULT_WOMAC }))
  const [videoFile, setVideoFile] = useState<File | null>(null)
  const [aiResult, setAiResult] = useState<ScreenResult | null>(null)
  const [lastScreeningId, setLastScreeningId] = useState<number | string | null>(null)
  const [aiLoading, setAiLoading] = useState(false)
  const [savedScreenings, setSavedScreenings] = useState<SavedScreening[]>([])
  const [screeningsLoading, setScreeningsLoading] = useState(false)
  const [screeningsError, setScreeningsError] = useState<string | null>(null)
  const [logoutOpen, setLogoutOpen] = useState(false)
  const [fieldMenuOpen, setFieldMenuOpen] = useState(false)
  const [doctorMenuOpen, setDoctorMenuOpen] = useState(false)
  const [referrals, setReferrals] = useState<Referral[]>([])

  const fetchSavedScreenings = useCallback(async () => {
    setScreeningsLoading(true)
    setScreeningsError(null)
    try {
      const res = await fetch(`${API_URL}/api/screenings?limit=50`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      })
      if (!res.ok) {
        throw new Error(`API ${res.status}`)
      }
      const payload: unknown = await res.json()
      const list = Array.isArray(payload)
        ? payload
        : Array.isArray((payload as { screenings?: unknown })?.screenings)
          ? (payload as { screenings: SavedScreening[] }).screenings
          : Array.isArray((payload as { items?: unknown })?.items)
            ? (payload as { items: SavedScreening[] }).items
            : Array.isArray((payload as { data?: unknown })?.data)
              ? (payload as { data: SavedScreening[] }).data
              : []
      setSavedScreenings(list as SavedScreening[])
    } catch (err) {
      console.error('Failed to fetch saved screenings:', err)
      setScreeningsError('load_error')
    } finally {
      setScreeningsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (role && (section === 'Patients' || section === 'Priority Cases')) {
      void fetchSavedScreenings()
    }
  }, [role, section, fetchSavedScreenings])

  const bmi = useMemo(() => {
    const h = Number(height) / 100
    const w = Number(weight)
    if (!Number.isFinite(h) || !Number.isFinite(w) || h <= 0 || w <= 0) return 0
    return Math.round((w / (h * h)) * 10) / 10
  }, [height, weight])

  const notify = (message: string) => { setToast(message); window.setTimeout(() => setToast(''), 2500) }
  const requestLogout = () => setLogoutOpen(true)
  const completeLogout = () => {
    setLogoutOpen(false)
    setRole(null)
    setSection('Overview')
    setStep(0)
    setSelected(null)
    setFieldMenuOpen(false)
    setDoctorMenuOpen(false)
    setToast('')
  }

  const buildCurrentPatient = (status: Patient['status'] = 'Saved Offline'): Patient | null => {
    if (!aiResult) return null
    const rawSum = computeWomacRawSum(womacAnswers)
    const normalized = computeWomacNormalized(womacAnswers)
    const score = Math.round(Number(aiResult.risk_score ?? 0))
    const risk = normalizeRisk(aiResult.risk_tier)
    const romVal = aiResult.biomarkers?.Knee_ROM_deg
    const rom = romVal != null && romVal !== '' ? `${roundNum(Number(romVal))}°` : '—'
    const gaitVal = aiResult.biomarkers?.Gait_Symmetry_pct
    const gait = gaitVal != null && gaitVal !== '' ? `${roundNum(Number(gaitVal))}%` : '—'
    const cleanName = patientName.trim() || t('thePatient')
    const existing = patients.find((pt) => pt.name.toLowerCase() === cleanName.toLowerCase() && pt.district === districtVal)
    return {
      id: existing?.id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: cleanName,
      age: age !== '' && Number.isFinite(Number(age)) ? Number(age) : null,
      sex: sexVal,
      phone: phone.trim(),
      village: village.trim(),
      district: districtVal,
      occupation: selectedOccupation,
      height: height !== '' && Number.isFinite(Number(height)) ? Number(height) : null,
      weight: weight !== '' && Number.isFinite(Number(weight)) ? Number(weight) : null,
      bmi: bmi > 0 ? bmi : null,
      squatting,
      morningStiffness,
      previousInjury,
      womacAnswers: { ...womacAnswers },
      womacRawSum: rawSum,
      womacNormalized: normalized,
      score,
      risk,
      rom,
      gait,
      status,
      screeningDate: new Date().toISOString().slice(0, 10),
      aiResult,
    }
  }

  const saveCurrentPatient = (status: Patient['status'] = 'Saved Offline'): Patient | null => {
    const record = buildCurrentPatient(status)
    if (!record) return null
    setPatients((old) => {
      const idx = old.findIndex((pt) => pt.id === record.id)
      if (idx >= 0) {
        const next = [...old]
        next[idx] = record
        return next
      }
      return [record, ...old]
    })
    return record
  }

  const createReferralFromPatient = (patient: Patient) => {
    setReferrals((old) => {
      if (old.some((r) => r.id === patient.id)) return old
      return [
        {
          ...patient,
          referralStatus: 'Pending',
          referredOn: new Date().toISOString().slice(0, 10),
        },
        ...old,
      ]
    })
  }

  if (!role) return <Welcome onChoose={setRole} />
  const field = role === 'field'
  return <div className={`app-shell ${field ? 'field-shell' : 'portal-shell'}`}>
    <header className="topbar"><Brand /><div className="topbar-right"><span className="demo-pill"><span className="live-dot" /> {t('prototypeWorkspace')}</span><LanguageMenu /><button className="icon-button" aria-label={t('theme')} onClick={() => notify(t('themeSettings'))}><Moon size={17} /></button><button className="avatar" onClick={requestLogout}>{field ? t('initialsWorker') : t('initialsDoctor')}</button></div></header>
    {field ? (
      <FieldApp
        {...{
          section, setSection, step, setStep, patients, setPatients, syncing, setSyncing,
          lastSyncTime, setLastSyncTime,
          patientName, setPatientName, phone, setPhone, village, setVillage,
          districtVal, setDistrictVal, height, setHeight, weight, setWeight, bmi,
          age, setAge, sexVal, setSexVal, selectedOccupation, setSelectedOccupation,
          squatting, setSquatting, morningStiffness, setMorningStiffness,
          previousInjury, setPreviousInjury, womacAnswers, setWomacAnswers,
          videoFile, setVideoFile, aiResult, setAiResult, aiLoading, setAiLoading,
          lastScreeningId, setLastScreeningId,
          savedScreenings, screeningsLoading, screeningsError, fetchSavedScreenings,
          saveCurrentPatient, createReferralFromPatient,
          notify, requestLogout, fieldMenuOpen, setFieldMenuOpen,
          reportOpen, setReportOpen, reportId, setReportId, selected, setSelected,
        }}
      />
    ) : (
      <PortalApp
        section={section}
        setSection={setSection}
        selected={selected}
        setSelected={setSelected}
        patients={patients}
        setPatients={setPatients}
        referrals={referrals}
        setReferrals={setReferrals}
        savedScreenings={savedScreenings}
        screeningsLoading={screeningsLoading}
        screeningsError={screeningsError}
        fetchSavedScreenings={fetchSavedScreenings}
        createReferralFromPatient={createReferralFromPatient}
        notify={notify}
        requestLogout={requestLogout}
        doctorMenuOpen={doctorMenuOpen}
        setDoctorMenuOpen={setDoctorMenuOpen}
      />
    )}
    <Toast message={toast} />
    {logoutOpen && <LogoutDialog onCancel={() => setLogoutOpen(false)} onConfirm={completeLogout} />}
  </div>
}

function Welcome({ onChoose }: { onChoose: (role: 'field' | 'doctor') => void }) {
  const { lang, setLang, t } = useLang()
  return <main className="welcome">
    <div className="language-switcher" aria-label={t('language')}>
      {LANGS.map((item) => <button key={item} className={lang === item ? 'active' : ''} onClick={() => setLang(item)}>{LANGUAGE_NAMES[item]}</button>)}
    </div>
    <div className="welcome-grid">
      <div className="welcome-copy">
        <Brand />
        <h1>{t('welcomeHeadline')}<br /><span>{t('welcomeHeadlineAccent')}</span></h1>
        <p>{t('ruralMaharashtra')}</p>
        <div className="trust-row"><ShieldCheck size={18} /> {t('screeningIndicatorNote')}</div>
      </div>
      <div className="role-panel">
        <div className="panel-kicker">{t('welcome')}</div>
        <h2>{t('chooseRole')}</h2>
        <div className="role-list">
          <button onClick={() => onChoose('field')} className="role-card"><div className="role-icon teal"><TabletSmartphone /></div><div><strong>{t('fieldWorker')}</strong><span>{t('conduct')}</span></div><ArrowRight /></button>
          <button onClick={() => onChoose('doctor')} className="role-card"><div className="role-icon blue"><Stethoscope /></div><div><strong>{t('doctor')}</strong><span>{t('review')}</span></div><ArrowRight /></button>
        </div>
        <div className="privacy-note"><ShieldCheck size={15} /> {t('screeningIndicatorNote')}</div>
      </div>
    </div>
  </main>
}

function FieldApp(p: any) {
  const { t, tf } = useLang()
  const pendingCount = p.patients.filter((pt: Patient) => pt.status === 'Saved Offline').length
  const nav = [
    { n: 'Overview', label: t('overview'), i: Home },
    { n: 'Patients', label: t('patients'), i: Users },
    { n: 'New Screening', label: t('newScreening'), i: Plus },
    { n: 'Sync Center', label: t('syncCenter'), i: Cloud },
    { n: 'Profile', label: t('profile'), i: UserRound },
  ]
  const sync = () => {
    if (pendingCount === 0) {
      p.notify(t('noPendingSync'))
      return
    }
    p.setSyncing(true)
    window.setTimeout(() => {
      p.setPatients((old: Patient[]) => old.map((pt) => pt.status === 'Saved Offline' ? { ...pt, status: 'Synced' } : pt))
      const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      p.setLastSyncTime(stamp)
      p.setSyncing(false)
      p.notify(t('allRecordsSynced'))
    }, 800)
  }
  return <>
    <aside className={`field-sidebar ${p.fieldMenuOpen ? 'mobile-open' : ''}`}>
      <Brand compact />
      <div className="worker-card">
        <div className="worker-avatar">{t('initialsWorker')}</div>
        <div><strong>{t('workerName')}</strong><span>{t('workerRole')}</span></div>
      </div>
      <nav>
        {nav.map(({ n, label, i: I }) => (
          <button
            key={n}
            className={p.section === n ? 'active' : ''}
            onClick={() => {
              if (n === 'New Screening') {
                p.setSection(n)
                p.setStep(0)
              } else {
                p.setSection(n)
              }
              p.setFieldMenuOpen(false)
            }}
          >
            <I size={18} />
            <span>{label}</span>
            {n === 'Sync Center' && pendingCount > 0 && <b>{pendingCount}</b>}
          </button>
        ))}
      </nav>
      <div className="offline-card">
        <div><span className="live-dot" /> {t('offlineReady')}</div>
        <small>{p.lastSyncTime ? tf('lastSyncAt', { time: p.lastSyncTime }) : t('lastSync')}</small>
        <button onClick={sync}>{p.syncing ? t('syncing') : t('syncNow')} <Cloud size={14} /></button>
      </div>
      <div className="menu-footer">
        <button onClick={() => p.notify(t('settingsOpened'))}><Settings size={18} /><span>{t('settings')}</span></button>
        <button className="logout-link" onClick={p.requestLogout}><LogOut size={18} /><span>{t('logout')}</span></button>
      </div>
    </aside>
    <main className="field-main">
      {p.fieldMenuOpen && <button className="mobile-backdrop" aria-label={t('closeMenu')} onClick={() => p.setFieldMenuOpen(false)} />}
      <div className="mobile-header">
        <button className="menu-trigger" aria-label={t('openMenu')} onClick={() => p.setFieldMenuOpen((open: boolean) => !open)}><Menu /></button>
        <Brand compact />
        <div className="avatar">{t('initialsWorker')}</div>
      </div>
      {p.section === 'New Screening' ? <Screening {...p} /> :
        p.section === 'Patients' ? <Patients {...p} /> :
          p.section === 'Sync Center' ? <SyncCenter {...p} pendingCount={pendingCount} onSync={sync} /> :
            p.section === 'Profile' ? <Profile {...p} /> :
              <FieldHome {...p} pendingCount={pendingCount} onStart={() => { p.setSection('New Screening'); p.setStep(0) }} onSync={sync} />}
    </main>
  </>
}

function LogoutDialog({ onCancel, onConfirm }: { onCancel: () => void; onConfirm: () => void }) {
  const { t } = useLang()
  return <div className="dialog-backdrop" role="presentation"><section className="logout-dialog" role="dialog" aria-modal="true" aria-labelledby="logout-title"><div className="dialog-icon"><LogOut size={20} /></div><h2 id="logout-title">{t('logoutTitle')}</h2><p>{t('logoutConfirmText')}</p><div className="dialog-actions"><button className="outline-button" onClick={onCancel}>{t('cancel')}</button><button className="primary-button logout-confirm" onClick={onConfirm}>{t('logout')} <LogOut size={16} /></button></div></section></div>
}

function FieldHome(p: any) {
  const { t, lang } = useLang()
  const highRiskCount = p.patients.filter((x: Patient) => x.risk === 'High').length
  return <div className="content">
    <div className="page-heading">
      <div>
        <span className="eyebrow">{formatTodayHeader(lang)}</span>
        <h1>{t('goodMorning')}</h1>
        <p className="muted">{t('fieldHomeDescription')}</p>
      </div>
      <LanguageMenu />
    </div>
    <Card className="hero-card">
      <div>
        <span className="eyebrow light">{t('todayFocus')}</span>
        <h2>{t('screenOneMore')}<br />{t('healthierKnees')}</h2>
        <p>{t('guidedCheck')}</p>
        <button className="primary-button" onClick={p.onStart}>{t('startScreening')} <ArrowRight size={17} /></button>
      </div>
      <div className="hero-art">
        <div className="joint-orbit"><HeartPulse size={54} /></div>
        <div className="art-label">{t('tenSec')}<br /><small>{t('motionCheck')}</small></div>
      </div>
    </Card>
    <div className="section-title">
      <h2>{t('todaysActivity')}</h2>
      <button className="text-button" onClick={() => p.setSection('Patients')}>{t('viewRecords')} <ArrowRight size={15} /></button>
    </div>
    <div className="stat-grid">
      <Card>
        <span className="stat-label">{t('patientsScreened')}</span>
        <strong>{p.patients.length}</strong>
        <small>{t('fromYesterday')}</small>
      </Card>
      <Card>
        <span className="stat-label">{t('needsAttention')}</span>
        <strong className={highRiskCount > 0 ? 'amber-text' : ''}>{highRiskCount}</strong>
        <small>{t('highRiskCases')}</small>
      </Card>
      <Card>
        <span className="stat-label">{t('waitingToSync')}</span>
        <strong>{p.pendingCount}</strong>
        <small>{p.pendingCount > 0 ? t('savedOnDevice') : t('pendingSyncZero')}</small>
        <button className="small-action" onClick={p.onSync}><Cloud size={14} /> {t('syncNow')}</button>
      </Card>
    </div>
  </div>
}

function Screening(p: any) {
  const { t } = useLang()
  return <div className="content screening">
    <div className="screening-top">
      <button className="back-button" onClick={() => p.step === 0 ? p.setSection('Overview') : p.setStep(p.step - 1)}><ArrowLeft size={16} /> {t('back')}</button>
      <span className="demo-pill"><span className="live-dot" /> {t('cameraOnlyModeBadge')}</span>
    </div>
    <div className={`screening-frame ${[0, 1, 2, 5].includes(p.step) ? 'aligned' : ''}`}>
      <div className="stepper">
        {steps.map((s, i: number) => <div className={`step ${i <= p.step ? 'done' : ''}`} key={s}><span>{i < p.step ? <Check size={12} /> : i + 1}</span><small>{t(s)}</small></div>)}
      </div>
      {p.step === 0 ? <Registration {...p} /> :
        p.step === 1 ? <History {...p} /> :
          p.step === 2 ? <Questionnaire {...p} /> :
            p.step === 3 ? <Motion {...p} /> :
              p.step === 4 ? <Analysis {...p} /> :
                p.step === 5 ? <Result {...p} /> :
                  <CarePlan {...p} />}
    </div>
  </div>
}

function StepHead({ kicker, title, copy }: any) { return <div className="step-head"><span className="eyebrow">{kicker}</span><h1>{title}</h1><p className="muted">{copy}</p></div> }
function Next({ onClick, children }: any) { const { t } = useLang(); return <button className="primary-button next-button" onClick={onClick}>{children ?? t('continueBtn')} <ArrowRight size={17} /></button> }

function Registration(p: any) {
  const { t, sex, district } = useLang()
  return <>
    <StepHead kicker={t('step1Kicker')} title={t('step1Title')} copy={t('step1Copy')} />
    <div className="screening-container">
      <Card className="form-card">
        <div className="form-grid">
          <label>{t('patientName')}<input placeholder={t('enterPatientName')} value={p.patientName} onChange={(e: any) => p.setPatientName(e.target.value)} /></label>
          <label>{t('age')}<input type="number" min="0" placeholder="—" value={p.age} onChange={(e: any) => p.setAge(e.target.value)} /></label>
          <label>{t('biologicalSex')}
            <select value={p.sexVal} onChange={(e: any) => p.setSexVal(e.target.value)}>
              <option value="">{t('selectOption')}</option>
              {['Female', 'Male', 'Other'].map((x) => <option key={x} value={x}>{sex(x)}</option>)}
            </select>
          </label>
          <label>{t('phoneNumber')}<input type="tel" placeholder={t('enterPhone')} value={p.phone} onChange={(e: any) => p.setPhone(e.target.value)} /></label>
          <label>{t('villageLocality')}<input placeholder={t('enterVillage')} value={p.village} onChange={(e: any) => p.setVillage(e.target.value)} /></label>
          <label>{t('district')}
            <select value={p.districtVal} onChange={(e: any) => p.setDistrictVal(e.target.value)}>
              <option value="">{t('selectDistrict')}</option>
              {DISTRICTS.map((d) => <option key={d.id} value={d.id}>{district(d.id)}</option>)}
            </select>
          </label>
          <label>{t('heightCm')}<input type="number" min="0" step="0.1" placeholder="cm" value={p.height} onChange={(e: any) => p.setHeight(e.target.value)} /></label>
          <label>{t('weightKg')}<input type="number" min="0" step="0.1" placeholder="kg" value={p.weight} onChange={(e: any) => p.setWeight(e.target.value)} /></label>
        </div>
        <div className="bmi-box"><Activity size={20} /><div><span>{t('bmiAuto')}</span><strong>{p.bmi > 0 ? p.bmi : '—'} {p.bmi > 0 && <small>{p.bmi >= 25 ? t('bmiHigh') : t('bmiHealthy')}</small>}</strong></div></div>
        <div className="form-footer"><button className="outline-button" onClick={() => p.setSection('Patients')}><Search size={16} /> {t('useExistingPatient')}</button><Next onClick={() => p.setStep(1)} /></div>
      </Card>
    </div>
  </>
}

function History(p: any) {
  const { t, tf, occupation } = useLang()
  const options = ['farm-labourer', 'sugarcane-cutter', 'farmer', 'forest-gatherer', 'construction-worker', 'homemaker']
  const displayName = p.patientName.trim() ? firstName(p.patientName) : t('thePatient')
  return <>
    <StepHead kicker={t('step2Kicker')} title={t('step2Title')} copy={tf('step2Copy', { name: displayName })} />
    <div className="screening-container">
      <Card className="question-card">
        <span className="question-label">{t('primaryOccupation')}</span>
        <div className="choice-grid">
          {options.map((x) => {
            const active = p.selectedOccupation === x
            return (
              <button
                key={x}
                type="button"
                className={active ? 'choice selected' : 'choice'}
                onClick={() => p.setSelectedOccupation(x)}
              >
                {occupation(x)}
                {active && <Check size={15} />}
              </button>
            )
          })}
        </div>
        <div className="divider" />
        <div className="quick-questions">
          <label className="quick-select-field">
            <span>{t('squattingPerDay')}</span>
            <select value={p.squatting} onChange={(e: any) => p.setSquatting(e.target.value)}>
              <option value="">{t('selectOption')}</option>
              <option value="lt1h">{t('lessThan1Hour')}</option>
              <option value="h1to2">{t('oneToTwoHours')}</option>
              <option value="gt2h">{t('moreThan2Hours')}</option>
            </select>
          </label>
          <label className="quick-select-field">
            <span>{t('morningStiffness')}</span>
            <select value={p.morningStiffness} onChange={(e: any) => p.setMorningStiffness(e.target.value)}>
              <option value="">{t('selectOption')}</option>
              <option value="lt15">{t('lessThan15Min')}</option>
              <option value="m15to30">{t('min15to30')}</option>
              <option value="gt30">{t('moreThan30Min')}</option>
            </select>
          </label>
          <label className="quick-select-field">
            <span>{t('previousInjury')}</span>
            <select value={p.previousInjury} onChange={(e: any) => p.setPreviousInjury(e.target.value)}>
              <option value="">{t('selectOption')}</option>
              <option value="no">{t('no')}</option>
              <option value="yes">{t('yes')}</option>
            </select>
          </label>
        </div>
      </Card>
      <Next onClick={() => p.setStep(2)} />
    </div>
  </>
}

function Questionnaire(p: any) {
  const { lang, setLang, t } = useLang()
  const [speakingId, setSpeakingId] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)

  const domainMeta: Array<{ id: WomacDomain; label: Key; max: number }> = [
    { id: 'pain', label: 'womacDomainPain', max: 8 },
    { id: 'stiffness', label: 'womacDomainStiffness', max: 8 },
    { id: 'function', label: 'womacDomainFunction', max: 16 },
  ]

  const rawSum = computeWomacRawSum(p.womacAnswers)
  const normalizedScore = computeWomacNormalized(p.womacAnswers)

  const playQuestion = (id: string, text: string) => {
    setMissing(false)
    if (speakingId === id) {
      stopSpeaking()
      setSpeakingId(null)
      return
    }
    speak(
      text,
      lang,
      () => setSpeakingId(id),
      () => setSpeakingId(null),
      () => {
        setSpeakingId(null)
        setMissing(true)
      },
    )
  }

  return <>
    <StepHead kicker={t('step3Kicker')} title={t('womacTitle')} copy={t('womacSubtitle')} />
    <div className="screening-container">
      <Card className="question-card womac-card">
        <div className="womac-header-row">
          <div className="womac-score-pills">
            <span className="womac-pill">{t('womacRawSum')}: <strong>{rawSum} / 32</strong></span>
            <span className="womac-pill womac-pill-primary">{t('womacNormalized')}: <strong>{normalizedScore} / 96</strong></span>
          </div>
          <button
            type="button"
            className="language-row womac-lang-btn"
            onClick={() => setLang(lang === 'en' ? 'hi' : lang === 'hi' ? 'mr' : 'en')}
          >
            <Languages size={16} />
            <strong>{lang === 'en' ? t('english') : lang === 'hi' ? t('hindi') : t('marathi')}</strong>
            <ChevronDown size={14} />
          </button>
        </div>

        {missing && <small className="muted womac-voice-note">{t('voiceMissing')}</small>}

        {domainMeta.map((domain) => {
          const items = WOMAC_QUESTIONS.filter((q) => q.domain === domain.id)
          const subtotal = items.reduce((sum, item) => sum + (Number(p.womacAnswers[item.id]) || 0), 0)
          return (
            <section className="womac-domain" key={domain.id}>
              <div className="womac-domain-head">
                <h3>{t(domain.label)}</h3>
                <span>{subtotal} / {domain.max}</span>
              </div>
              <div className="womac-list">
                {items.map((item) => {
                  const current = Number(p.womacAnswers[item.id]) || 0
                  const qIndex = WOMAC_QUESTIONS.findIndex((q) => q.id === item.id) + 1
                  const questionText = t(item.key)
                  const isPlaying = speakingId === item.id
                  return (
                    <div className="womac-item" key={item.id}>
                      <div className="womac-item-head">
                        <span className="womac-q-num">{qIndex}</span>
                        <p>{questionText}</p>
                        <button
                          type="button"
                          className="womac-audio-btn"
                          aria-label={`${isPlaying ? t('stop') : t('playQuestion')}: ${questionText}`}
                          onClick={() => playQuestion(item.id, questionText)}
                        >
                          <Play size={13} fill="currentColor" />
                        </button>
                      </div>
                      <div className="womac-scale" role="radiogroup" aria-label={questionText}>
                        {WOMAC_SCALE_KEYS.map((labelKey, scoreValue) => {
                          const selected = current === scoreValue
                          return (
                            <button
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              key={labelKey}
                              className={`womac-option ${selected ? 'selected' : ''}`}
                              onClick={() =>
                                p.setWomacAnswers((prev: Record<string, number>) => ({
                                  ...prev,
                                  [item.id]: scoreValue,
                                }))
                              }
                            >
                              <b>{scoreValue}</b>
                              <span>{t(labelKey)}</span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          )
        })}

        <div className="womac-summary-footer">
          <div>
            <span>{t('womacRawSum')}</span>
            <strong>{rawSum} / 32</strong>
          </div>
          <div>
            <span>{t('womacNormalized')}</span>
            <strong>{normalizedScore} / 96</strong>
          </div>
        </div>
      </Card>
      <Next onClick={() => p.setStep(3)}>{t('continueMotion')}</Next>
    </div>
  </>
}

function Motion(p: any) {
  const { t, tf } = useLang()
  const helpers: FormatHelpers = { t, tf }
  const [running, setRunning] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const live: ScreenResult | null = p.aiResult
  const hasVideo = Boolean(p.videoFile)
  const tier = live ? normalizeRisk(live.risk_tier) : null
  const biomarkerRows = getBiomarkerEntries(live?.biomarkers, helpers)
  const trackingRows = getTrackingEntries(live?.tracking_meta, helpers)
  const shapItems = live?.shap_contributions ?? []

  const runLiveScreening = async () => {
    if (!p.videoFile) {
      p.notify(t('noVideoSelectedError'))
      return
    }
    setRunning(true)
    p.setAiLoading(true)
    try {
      const normalizedWomac = computeWomacNormalized(p.womacAnswers)
      const womacRatings = WOMAC_QUESTIONS.map((q) => Number(p.womacAnswers[q.id]) || 0)
      const formData = new FormData()
      formData.append('womac_score', String(normalizedWomac))
      formData.append('womac_answers', JSON.stringify(womacRatings))
      if (p.age !== '') formData.append('age', String(p.age))
      if (p.bmi > 0) formData.append('bmi', String(p.bmi))
      if (p.sexVal) formData.append('gender', p.sexVal.toLowerCase())
      formData.append('patient_name', p.patientName.trim())
      if (p.height !== '') formData.append('height_cm', String(p.height))
      if (p.weight !== '') formData.append('weight_kg', String(p.weight))
      formData.append('phone', p.phone.trim())
      formData.append('village', p.village.trim())
      formData.append('district', p.districtVal)
      formData.append('occupation', p.selectedOccupation)
      formData.append('squatting', p.squatting)
      formData.append('morning_stiffness', p.morningStiffness)
      formData.append('previous_injury', p.previousInjury)
      formData.append('video', p.videoFile)

      const res = await fetch(`${API_URL}/api/screen`, {
        method: 'POST',
        body: formData,
      })
      if (!res.ok) {
        let detail = `API ${res.status}`
        try {
          const errBody = await res.json()
          if (errBody?.detail) detail = `${detail}: ${String(errBody.detail)}`
        } catch { /* ignore JSON parse failure */ }
        throw new Error(detail)
      }
      const data: ScreenResult = await res.json()
      p.setAiResult(data)
      p.setLastScreeningId(data.screening_id ?? null)
      void p.fetchSavedScreenings()
      p.setStep(4)
    } catch (err) {
      console.error(err)
      p.notify(t('apiError'))
    } finally {
      setRunning(false)
      p.setAiLoading(false)
    }
  }

  const clearVideo = () => {
    p.setVideoFile(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  return <>
    <StepHead kicker={t('step4Kicker')} title={t('step4Title')} copy={t('step4Copy')} />
    <div className="motion-layout">
      <Card className="sensor-card">
        <div className="sensor-status"><span className="live-dot" /> ESP32 + MPU6050 <Badge>{t('naCameraOnly')}</Badge></div>
        <div className="sensor-status video-status"><span className="live-dot" /> {t('videoAnalysis')} <Badge>{running ? t('cameraActive') : hasVideo ? t('ready') : '—'}</Badge></div>
        <div className="knee-visual"><div className="knee-ring"><Activity size={54} /></div><div className="motion-instruction">{running ? t('assessmentRunning') : t('performBends')}<small>{running ? t('capturingMovement') : hasVideo ? t('ready') : t('videoRequiredPrompt')}</small></div></div>
        <div className="sensor-metrics">
          <div><span>BLE</span><strong><Bluetooth size={14} /> {t('notConnected')}</strong></div>
          <div><span>{t('fileNameLabel')}</span><strong>{p.videoFile ? p.videoFile.name.slice(0, 14) : '—'}</strong></div>
          <div><span>{t('fileSizeLabel')}</span><strong>{p.videoFile ? `${(p.videoFile.size / (1024 * 1024)).toFixed(2)} MB` : '—'}</strong></div>
          <div><span>{t('fileTypeLabel')}</span><strong>{p.videoFile?.type || '—'}</strong></div>
        </div>
        <div className="video-upload-box">
          <label className="video-upload-label">
            <span>{t('videoUploadLabel')}</span>
            <input
              ref={fileInputRef}
              type="file"
              accept="video/*"
              onChange={(e: any) => p.setVideoFile(e.target.files?.[0] ?? null)}
            />
          </label>
          {p.videoFile ? (
            <div className="video-file-chip">
              <span>{t('videoSelected')}: <strong>{p.videoFile.name}</strong> ({(p.videoFile.size / (1024 * 1024)).toFixed(2)} MB)</span>
              <button type="button" className="text-button" onClick={clearVideo}>{t('removeVideo')}</button>
            </div>
          ) : (
            <p className="video-required-prompt"><AlertTriangle size={14} /> {t('videoRequiredPrompt')}</p>
          )}
        </div>
        <button
          className="primary-button full"
          disabled={running || !hasVideo}
          onClick={runLiveScreening}
        >
          <Play size={16} fill="currentColor" /> {running ? t('measuring') : t('beginAssessment')}
        </button>
        <div className="assessment-note"><TabletSmartphone size={16} /> {t('cameraOnlyModeBadge')}</div>
      </Card>
      <Card className="metrics-card">
        <div className="card-heading">
          <div>
            <span className="eyebrow">{t('liveReadings')}</span>
            <h3>{t('kneeKinematics')}</h3>
          </div>
          {live && tier && (
            <Badge risk={tier}>
              {roundNum(Number(live.risk_score ?? 0))}/100 · {tier.toUpperCase()}
            </Badge>
          )}
        </div>
        {!live && <p className="muted live-empty-note">{t('noLiveReadingsYet')}</p>}
        <div className="reading-grid">
          {biomarkerRows.map(([label, value]) => (
            <div key={label}>
              <span>{label}</span>
              <strong>{value}</strong>
            </div>
          ))}
        </div>
        <div className="reading-section">
          <h3>{t('trackingMetaTitle')} <small>{live?.modality ?? t('naCameraOnly')}</small></h3>
          {trackingRows.length > 0 ? (
            <div className="reading-grid">
              {trackingRows.map(([label, value]) => (
                <div key={label}>
                  <span>{label}</span>
                  <strong>{value}</strong>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted live-empty-note">{t('noTrackingData')}</p>
          )}
        </div>
        {shapItems.length > 0 && tier && (
          <div className="reading-section">
            <h3>{t('shapTitle')}</h3>
            <div className="mini-shap-list">
              {shapItems.slice(0, 4).map((s) => {
                const pct = Math.min(100, Math.abs(Number(s.impact_pct ?? 0)))
                const impactLabel = s.impact != null ? String(s.impact) : `${roundNum(pct)}%`
                return (
                  <div className="mini-shap-row" key={s.feature}>
                    <span>{humanizeKey(s.feature)}</span>
                    <strong>{impactLabel}</strong>
                    <div className="progress-track">
                      <i style={{ width: `${pct}%`, backgroundColor: RISK_COLORS[tier].color }} />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </Card>
    </div>
  </>
}

function Analysis(p: any) {
  const { t } = useLang()
  const [done, setDone] = useState(false)
  return <Card className="analysis-card">
    <div className="analysis-orb"><Sparkles size={48} /></div>
    <span className="eyebrow">{t('aiScreening')}</span>
    <h1>{t('readingFullPicture')}</h1>
    <p className="muted">{t('combiningSignals')}</p>
    <div className="analysis-list">
      {[t('patientHistory'), t('painMobility'), t('kneeMotion'), t('gaitPattern'), t('riskFactors')].map((x) => (
        <div key={x} className="analysis-row"><span className="analysis-check"><Check size={13} /></span>{x}<span className="analysis-line"><i /></span><small>{p.aiResult ? t('analyzed') : '—'}</small></div>
      ))}
    </div>
    <button className="primary-button" onClick={() => { setDone(true); p.setStep(5) }}>{done ? t('analysisComplete') : t('viewScreeningResult')} <ArrowRight size={17} /></button>
    <p className="tiny-note"><ShieldCheck size={13} /> {t('screeningIndicatorNote')}</p>
  </Card>
}

function Result(p: any) {
  const { t, tf, risk: riskLabel, sex } = useLang()
  const helpers: FormatHelpers = { t, tf }
  const displayName = p.patientName.trim() || t('thePatient')
  const live: ScreenResult | null = p.aiResult

  if (!live) {
    return <>
      <StepHead kicker={t('step6Kicker')} title={tf('clearNextStep', { name: displayName })} copy={t('noResultYet')} />
      <div className="screening-container">
        <Card className="result-card empty-result-card">
          <p className="muted">{t('noResultYet')}</p>
          <button className="primary-button" onClick={() => p.setStep(3)}>
            <ArrowLeft size={16} /> {t('goToMotion')}
          </button>
        </Card>
      </div>
    </>
  }

  const score = Math.round(Number(live.risk_score ?? 0))
  const risk: Risk = normalizeRisk(live.risk_tier)
  const palette = RISK_COLORS[risk]
  const womacNormalized = computeWomacNormalized(p.womacAnswers)
  const screeningId = p.lastScreeningId ?? live.screening_id ?? null

  const shapItems = live.shap_contributions ?? []
  const biomarkerRows = getBiomarkerEntries(live.biomarkers, helpers)
  const trackingRows = getTrackingEntries(live.tracking_meta, helpers)

  const handleGenerateReport = () => {
    const saved = p.saveCurrentPatient('Saved Offline')
    if (saved) {
      p.setReportId(saved.id)
      p.setReportOpen(true)
      p.setSection('Patients')
      p.notify(t('reportGenerated'))
    }
  }

  const handleGenerateReferral = () => {
    const saved = p.saveCurrentPatient('Needs review')
    if (saved) {
      p.createReferralFromPatient(saved)
      p.notify(t('referralAdded'))
    }
  }

  return <>
    <StepHead kicker={t('step6Kicker')} title={tf('clearNextStep', { name: displayName })} copy={t('followUpFactors')} />
    <div className="screening-container">
      <Card className="result-card">
        <div className="result-top">
          <RiskGauge score={score} risk={risk} />
          <div>
            <Badge risk={risk}>{tf('riskBadgeLabel', { risk: risk.toUpperCase() })}</Badge>
            {screeningId != null && (
              <p className="saved-screening-note">
                <Database size={14} /> {tf('savedAsScreening', { id: screeningId })}
              </p>
            )}
            <h2>{live.modality ? `AI Mode: ${live.modality}` : tf('riskResultHeading', { risk: riskLabel(risk) })}</h2>
            <p>
              {t('clinicalEvaluation')} · {t('womacNormalized')}: <strong>{womacNormalized}/96</strong>
              {p.age ? ` · ${tf('ageYears', { n: p.age })}` : ''}
              {p.sexVal ? ` · ${sex(p.sexVal)}` : ''}
              {p.bmi > 0 ? ` · ${t('bmi')} ${p.bmi}` : ''}
            </p>
          </div>
        </div>
        <div className="result-divider" />
        <section className="risk-contributors">
          <h3>{t('shapTitle')}</h3>
          {shapItems.length > 0 ? (
            <div className="factor-grid">
              {shapItems.map((s) => {
                const pct = Math.min(100, Math.abs(Number(s.impact_pct ?? 0)))
                const impactLabel = s.impact != null ? String(s.impact) : `${roundNum(pct)}%`
                return (
                  <div className="factor" key={s.feature}>
                    <span>{humanizeKey(s.feature)}</span>
                    <strong>{impactLabel}</strong>
                    <div className="progress-track">
                      <i style={{ width: `${pct}%`, backgroundColor: palette.color }} />
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <p className="muted">{t('noShapData')}</p>
          )}
        </section>
        <section className="marker-list" style={{ backgroundColor: palette.bg }}>
          <strong style={{ color: palette.text }}>{t('keyMarkers')}</strong>
          <div className="marker-grid">
            {biomarkerRows.map(([label, value]) => (
              <span key={label}>
                <Check style={{ color: palette.text, backgroundColor: `${palette.color}33` }} />
                {label}: {value}
              </span>
            ))}
          </div>
        </section>
        <section className="marker-list tracking-meta-section">
          <strong>{t('trackingMetaTitle')}</strong>
          {trackingRows.length > 0 ? (
            <div className="marker-grid">
              {trackingRows.map(([label, value]) => (
                <span key={label}>
                  <Check />
                  {label}: {value}
                </span>
              ))}
            </div>
          ) : (
            <p className="muted">{t('noTrackingData')}</p>
          )}
        </section>
      </Card>
      <div className="result-actions">
        <div className="result-actions-left">
          <button className="outline-button" onClick={handleGenerateReport}>{t('generateReport')}</button>
          <button className="outline-button" onClick={handleGenerateReferral}>{t('generateReferral')}</button>
        </div>
        <Next onClick={() => p.setStep(6)}>{t('viewCarePlan')}</Next>
      </div>
    </div>
  </>
}

function CarePlan(p: any) {
  const { t, tf, occupation } = useLang()
  const displayName = p.patientName.trim() || t('thePatient')
  const exercises: Key[] = ['exQuadSets', 'exLegRaises', 'exHeelSlides']
  const guidanceHeading = p.selectedOccupation ? occupation(p.selectedOccupation) : t('ergonomicGuidanceTitle')

  const handleSaveFinish = () => {
    const saved = p.saveCurrentPatient('Saved Offline')
    if (!saved) {
      p.notify(t('noResultYet'))
      return
    }
    p.setSelected(saved)
    p.notify(t('screeningCompleted'))
    window.setTimeout(() => {
      p.setStep(0)
      p.setSection('Patients')
    }, 600)
  }

  return <>
    <StepHead kicker={t('step7Kicker')} title={tf('carePlanTitle', { name: displayName })} copy={t('carePlanCopy')} />
    <div className="care-grid">
      <Card>
        <div className="card-heading"><div><span className="eyebrow">{t('movement')}</span><h3>{t('gentleExercises')}</h3></div><Activity /></div>
        {exercises.map((x, i) => <button className="exercise" key={x} onClick={() => p.notify(tf('exerciseDoseShort', { name: t(x) }))}><div className="exercise-icon">0{i + 1}</div><div><strong>{t(x)}</strong><span>{t('exerciseDose')}</span></div><ArrowRight size={15} /></button>)}
      </Card>
      <Card>
        <span className="eyebrow">{t('livelihoodErgonomics')}</span>
        <h3>{guidanceHeading}</h3>
        <p className="care-copy">{t('farmerGuidance')}</p>
        <div className="care-tip"><ShieldCheck size={16} /> {t('preventionGuidance')}</div>
        <button className="primary-button full" onClick={handleSaveFinish}>{t('saveFinish')} <Check size={16} /></button>
      </Card>
    </div>
    <Card className="delivery-card">
      <div><span className="eyebrow">{t('shareWithPatient')}</span><h3>{t('deliverCarePlan')}</h3></div>
      <div className="delivery-actions">
        <button onClick={() => p.notify(t('carePlanSent'))}><Send size={18} /> {t('sendPhone')}</button>
        <button onClick={() => window.print()}><Printer size={18} /> {t('printSlip')}</button>
        <button onClick={() => {
          const saved = p.saveCurrentPatient('Saved Offline')
          if (saved) {
            p.setReportId(saved.id)
            p.setReportOpen(true)
            p.setSection('Patients')
          } else {
            p.notify(t('noResultYet'))
          }
        }}><FileText size={18} /> {t('generateReport')}</button>
      </div>
    </Card>
  </>
}

function SavedScreeningsSection({
  records,
  loading,
  error,
  onRefresh,
}: {
  records: SavedScreening[]
  loading: boolean
  error: string | null
  onRefresh: () => void
}) {
  const { t, tf, risk: riskLabel, district: districtName, date } = useLang()

  return (
    <Card className="queue-card saved-screenings-card">
      <div className="table-toolbar saved-screenings-toolbar">
        <div className="saved-screenings-head">
          <div className="saved-screenings-title">
            <Database size={16} />
            <strong>{t('savedScreeningsTitle')}</strong>
            <Badge>{tf('savedDbBadge', { n: records.length })}</Badge>
          </div>
          <small className="muted">{t('savedScreeningsSubtitle')}</small>
        </div>
        <button
          type="button"
          className="outline-button refresh-button"
          disabled={loading}
          onClick={onRefresh}
        >
          <RefreshCw size={14} className={loading ? 'spin-icon' : ''} />
          {loading ? t('refreshing') : t('refreshBtn')}
        </button>
      </div>

      {error ? (
        <div className="empty-state screenings-error-state">
          <AlertTriangle size={16} />
          <span>{t('screeningsLoadError')}</span>
        </div>
      ) : loading && records.length === 0 ? (
        <div className="empty-state">{t('loadingScreenings')}</div>
      ) : records.length === 0 ? (
        <div className="empty-state">{t('noSavedScreenings')}</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('colId')}</th>
                <th>{t('colDate')}</th>
                <th>{t('colPatient')}</th>
                <th>{t('colAge')}</th>
                <th>{t('colLocation')}</th>
                <th>{t('colWomac')}</th>
                <th>{t('colRiskScore')}</th>
                <th>{t('colRiskTier')}</th>
              </tr>
            </thead>
            <tbody>
              {records.map((rec, index) => {
                const rawRisk = rec.risk_tier ?? 'Low'
                const tier = normalizeRisk(rawRisk)
                const villageStr = rec.village?.trim() ?? ''
                const districtStr = rec.district ? districtName(rec.district) : ''
                const location = [villageStr, districtStr].filter(Boolean).join(', ') || '—'
                const womacVal = rec.womac_score != null && rec.womac_score !== '' ? `${roundNum(Number(rec.womac_score))} / 96` : '—'
                const riskScoreVal = rec.risk_score != null && rec.risk_score !== '' ? `${roundNum(Number(rec.risk_score))}%` : '—'
                const rowKey = String(rec.screening_id ?? rec.id ?? `row-${index}`)
                return (
                  <tr key={rowKey}>
                    <td><strong>{getScreeningId(rec)}</strong></td>
                    <td>{formatRecordDate(rec.created_at ?? rec.screening_date, date)}</td>
                    <td><strong>{rec.patient_name?.trim() || '—'}</strong></td>
                    <td>{rec.age != null && rec.age !== '' ? rec.age : '—'}</td>
                    <td>{location}</td>
                    <td>{womacVal}</td>
                    <td><strong>{riskScoreVal}</strong></td>
                    <td>
                      <Badge risk={tier}>{riskLabel(tier)}</Badge>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

function Patients(p: any) {
  const { t, tf, risk, district } = useLang()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('All')
  const shown = p.patients.filter((x: Patient) => (filter === 'All' || x.risk === filter) && searchText(x).includes(query.toLowerCase()))

  if (p.reportOpen) {
    const target = p.patients.find((x: Patient) => x.id === p.reportId) ?? p.patients[0]
    if (target) return <PatientReport patient={target} onBack={() => p.setReportOpen(false)} />
  }

  return <div className="content">
    <div className="page-heading">
      <div>
        <span className="eyebrow">{tf('fieldRecordsTotal', { n: p.patients.length })}</span>
        <h1>{t('patientsHeading')}</h1>
        <p className="muted">{t('sessionRecordsNote')}</p>
      </div>
      <button className="primary-button" onClick={() => { p.setSection('New Screening'); p.setStep(0) }}><Plus size={17} /> {t('newPatient')}</button>
    </div>
    <div className="search-row">
      <div className="search-box"><Search size={16} /><input placeholder={t('searchPatients')} aria-label={t('searchPatients')} value={query} onChange={(e) => setQuery(e.target.value)} /></div>
      <select className="outline-button" aria-label={t('riskWord')} value={filter} onChange={(e) => setFilter(e.target.value)}>
        <option value="All">{t('all')}</option>
        <option value="Low">{risk('Low')}</option>
        <option value="Moderate">{risk('Moderate')}</option>
        <option value="High">{risk('High')}</option>
      </select>
    </div>
    <div className="patient-list large">
      {shown.length ? shown.map((x: Patient) => (
        <button className="patient-row" key={x.id} onClick={() => { p.setReportId(x.id); p.setReportOpen(true) }}>
          <div className="patient-initial">{initialsOf(x.name)}</div>
          <div className="patient-name">
            <strong>{x.name}</strong>
            <span>
              {x.age != null ? tf('ageYears', { n: x.age }) : '—'}
              {x.village ? ` · ${x.village}` : ''}
              {x.district ? `, ${district(x.district)}` : ''}
            </span>
          </div>
          <Badge risk={x.risk}>{risk(x.risk)}</Badge>
          <strong className="score">{x.score}<small>/100</small></strong>
          <ArrowRight size={16} />
        </button>
      )) : (
        <Card>
          <h3>{p.patients.length === 0 ? t('emptyPatientsTitle') : t('noPatientsFound')}</h3>
          <p className="muted">{p.patients.length === 0 ? t('emptyPatientsCopy') : ''}</p>
          {p.patients.length === 0 ? (
            <button className="primary-button" onClick={() => { p.setSection('New Screening'); p.setStep(0) }}><Plus size={16} /> {t('startScreening')}</button>
          ) : (
            <button className="outline-button" onClick={() => { setQuery(''); setFilter('All') }}>{t('clearFilters')}</button>
          )}
        </Card>
      )}
    </div>
    <div className="saved-screenings-spacer">
      <SavedScreeningsSection
        records={p.savedScreenings}
        loading={p.screeningsLoading}
        error={p.screeningsError}
        onRefresh={() => { void p.fetchSavedScreenings() }}
      />
    </div>
  </div>
}

const SQUAT: Record<Band, Key> = { lt1h: 'lessThan1Hour', h1to2: 'oneToTwoHours', gt2h: 'moreThan2Hours', lt15: 'lessThan15Min', m15to30: 'min15to30', gt30: 'moreThan30Min' }

function PatientReport({ patient, onBack }: { patient: Patient; onBack: () => void }) {
  const { t, tf, riskPhrase, sex, occupation, district, date } = useLang()
  const helpers: FormatHelpers = { t, tf }
  const occ = patient.occupation ? occupation(patient.occupation) : '—'
  const biomarkerRows = getBiomarkerEntries(patient.aiResult?.biomarkers, helpers)
  const trackingRows = getTrackingEntries(patient.aiResult?.tracking_meta, helpers)
  const shapItems = patient.aiResult?.shap_contributions ?? []
  const level = patient.risk
  const summary = { High: t('combinedRiskText'), Moderate: t('combinedRiskModerate'), Low: t('combinedRiskLow') }[level]
  const interpretation = { High: t('clinicalEvalShort'), Moderate: t('interpModerate'), Low: t('interpLow') }[level]
  const nextTitle = { High: t('referForEvaluation'), Moderate: t('nextModerate'), Low: t('nextLow') }[level]
  const nextCopy = { High: t('discussWithClinician'), Moderate: t('nextModerateCopy'), Low: t('nextLowCopy') }[level]
  const place = [patient.village, patient.district ? district(patient.district) : ''].filter(Boolean).join(', ') || '—'

  return <div className="content report-page">
    <button className="back-button" onClick={onBack}><ArrowLeft size={16} /> {t('backToPatients')}</button>
    <div className="page-heading report-heading">
      <div>
        <span className="eyebrow">{t('screeningReport')}</span>
        <h1>{patient.name}</h1>
        <p className="report-patient-meta">{patient.age != null ? tf('ageYears', { n: patient.age }) : '—'} · {occ}</p>
        <p className="muted">{tf('completedScreening', { date: patient.screeningDate ? date(patient.screeningDate) : '—', place })}</p>
      </div>
      <Badge risk={patient.risk}>{tf('riskScoreLine', { risk: riskPhrase(patient.risk).toUpperCase(), score: patient.score })}</Badge>
    </div>
    <div className="report-grid">
      <Card>
        <span className="eyebrow">{t('patientScreeningSummary')}</span>
        <div className="report-facts">
          <span>{t('age')}<strong>{patient.age != null ? tf('ageYears', { n: patient.age }) : '—'}</strong></span>
          <span>{t('biologicalSex')}<strong>{patient.sex ? sex(patient.sex) : '—'}</strong></span>
          <span>{t('bmi')}<strong>{patient.bmi != null ? patient.bmi.toFixed(1) : '—'}</strong></span>
          <span>{t('occupation')}<strong>{occ}</strong></span>
          <span>{t('phoneNumber')}<strong>{patient.phone || '—'}</strong></span>
          <span>{t('womacNormalized')}<strong>{patient.womacNormalized} / 96 ({patient.womacRawSum} / 32)</strong></span>
        </div>
      </Card>
      <Card>
        <span className="eyebrow">{t('relevantRiskHistory')}</span>
        <div className="report-list">
          <p>{t('primaryOccupation')} <strong>{occ}</strong></p>
          <p>{t('squattingPerDay')} <strong>{patient.squatting ? t(SQUAT[patient.squatting]) : '—'}</strong></p>
          <p>{t('morningStiffness')} <strong>{patient.morningStiffness ? t(SQUAT[patient.morningStiffness]) : '—'}</strong></p>
          <p>{t('previousInjury')} <strong>{patient.previousInjury === 'yes' ? t('yes') : patient.previousInjury === 'no' ? t('no') : '—'}</strong></p>
        </div>
      </Card>
      <Card>
        <span className="eyebrow">{t('sensorKinematics')}</span>
        <div className="report-facts">
          {biomarkerRows.map(([label, value]) => (
            <span key={label}>{label}<strong>{value}</strong></span>
          ))}
        </div>
      </Card>
      <Card>
        <span className="eyebrow">{t('trackingMetaTitle')}</span>
        {trackingRows.length > 0 ? (
          <div className="report-facts">
            {trackingRows.map(([label, value]) => (
              <span key={label}>{label}<strong>{value}</strong></span>
            ))}
          </div>
        ) : (
          <p className="muted">{t('noTrackingData')}</p>
        )}
      </Card>
      <Card className="report-risk">
        <span className="eyebrow">{t('combinedRisk')}</span>
        <div className="report-risk-line">
          <strong style={{ color: RISK_COLORS[patient.risk].color }}>{patient.score} <small>/ 100</small></strong>
          <Badge risk={patient.risk}>{riskPhrase(patient.risk).toUpperCase()}</Badge>
        </div>
        <p>{summary}</p>
        {shapItems.length > 0 ? (
          <div className="marker-grid">
            {shapItems.map((s) => (
              <span key={s.feature}>
                <Check /> {humanizeKey(s.feature)}: {s.impact != null ? String(s.impact) : `${roundNum(Math.abs(Number(s.impact_pct ?? 0)))}%`}
              </span>
            ))}
          </div>
        ) : (
          <p className="muted">{t('noShapData')}</p>
        )}
      </Card>
    </div>
    <div className="report-bottom">
      <Card><span className="eyebrow">{t('clinicalInterpretation')}</span><h3>{interpretation}</h3><p className="muted">{t('decisionSupportNote')}</p></Card>
      <Card><span className="eyebrow">{t('recommendedNextSteps')}</span><h3>{nextTitle}</h3><p className="muted">{nextCopy}</p></Card>
    </div>
  </div>
}

function SyncCenter(p: any) {
  const { t, tf } = useLang()
  const syncedCount = p.patients.filter((pt: Patient) => pt.status === 'Synced').length
  return <div className="content">
    <div className="page-heading">
      <div>
        <span className="eyebrow">{t('offlineFirst')}</span>
        <h1>{t('syncCenterTitle')}</h1>
        <p className="muted">{t('workStaysSafe')}</p>
      </div>
      <div className="connected"><Wifi size={15} /> {t('internetConnected')}</div>
    </div>
    <div className="sync-hero">
      <Cloud size={28} />
      <div>
        <strong>{p.syncing ? tf('syncingRecords', { n: p.pendingCount }) : p.pendingCount > 0 ? tf('assessmentsWaiting', { n: p.pendingCount }) : t('noPendingSync')}</strong>
        <span>{p.syncing ? t('validatingRecords') : p.lastSyncTime ? tf('lastSyncAt', { time: p.lastSyncTime }) : t('lastSync')}</span>
      </div>
      <button className="primary-button" disabled={p.syncing || p.pendingCount === 0} onClick={p.onSync}>{p.syncing ? t('syncing') : t('syncNow')} <Cloud size={16} /></button>
    </div>
    <div className="stat-grid">
      <Card><span className="stat-label">{t('pending')}</span><strong>{p.pendingCount}</strong><small>{t('offlineRecords')}</small></Card>
      <Card><span className="stat-label">{t('syncedToday')}</span><strong>{syncedCount}</strong><small className="positive">{t('allRecordsSafe')}</small></Card>
      <Card><span className="stat-label">{t('lastSyncLabel')}</span><strong className="time-stat">{p.lastSyncTime || '—'}</strong><small>{p.lastSyncTime ? tf('lastSyncAt', { time: p.lastSyncTime }) : t('lastSync')}</small></Card>
    </div>
  </div>
}

function Profile(p: any) {
  const { t, district } = useLang()
  return <div className="content">
    <StepHead kicker={t('fieldWorkerAccount')} title={t('myProfile')} copy={t('profileCopy')} />
    <Card className="profile-card">
      <div className="worker-avatar">{t('initialsWorker')}</div>
      <h2>{t('workerName')}</h2>
      <p className="muted">{t('workerRole')}</p>
      <div className="case-details">
        <span>{t('workerId')} <b>—</b></span>
        <span>{t('district')} <b>{p.districtVal ? district(p.districtVal) : '—'}</b></span>
        <span>{t('language')} <LanguageMenu /></span>
      </div>
      <button className="outline-button" onClick={() => p.notify(t('profileEditing'))}>{t('editProfile')}</button>
      <button className="outline-button" onClick={() => p.notify(t('settingsOpened'))}>{t('settings')} <Settings size={15} /></button>
    </Card>
  </div>
}

function PortalApp(p: any) {
  const { t } = useLang()
  const highCount = p.patients.filter((x: Patient) => x.risk === 'High').length
  const nav = [
    { n: 'Overview', label: t('overview'), i: Home },
    { n: 'Priority Cases', label: t('priorityCases'), i: AlertTriangle },
    { n: 'Patients', label: t('patients'), i: Users },
    { n: 'Screening Analytics', label: t('screeningAnalytics'), i: LineChart },
    { n: 'District Map', label: t('districtMap'), i: MapPin },
    { n: 'Referrals', label: t('referrals'), i: Send },
    { n: 'Settings', label: t('settings'), i: Settings },
  ]
  return <>
    <aside className={`portal-sidebar ${p.doctorMenuOpen ? 'mobile-open' : ''}`}>
      <Brand compact />
      <div className="portal-user">
        <div className="doctor-avatar">{t('initialsDoctor')}</div>
        <div><strong>{t('doctorName')}</strong><span>{t('doctorRole')}</span></div>
      </div>
      <nav>
        {nav.map(({ n, label, i: I }) => (
          <button
            className={p.section === n ? 'active' : ''}
            onClick={() => { n === 'Settings' ? p.notify(t('settingsOpened')) : p.setSection(n); p.setDoctorMenuOpen(false) }}
            key={n}
          >
            <I size={17} />
            {label}
            {n === 'Priority Cases' && highCount > 0 && <b>{highCount}</b>}
          </button>
        ))}
      </nav>
      <div className="sidebar-footer">
        <div><span className="live-dot" /> {t('dataSystems')}</div>
        <small>{t('demoWorkspace')}</small>
        <button className="portal-logout" onClick={p.requestLogout}><LogOut size={17} /> {t('logout')}</button>
      </div>
    </aside>
    <main className="portal-main">
      {p.doctorMenuOpen && <button className="mobile-backdrop" aria-label={t('closeMenu')} onClick={() => p.setDoctorMenuOpen(false)} />}
      <div className="mobile-header doctor-mobile-header">
        <button className="menu-trigger" aria-label={t('openMenu')} onClick={() => p.setDoctorMenuOpen((open: boolean) => !open)}><Menu /></button>
        <Brand compact />
        <span style={{ marginRight: 10 }}><LanguageMenu /></span>
        <div className="avatar">{t('initialsDoctor')}</div>
      </div>
      <header className="portal-header">
        <div>
          <span className="eyebrow">{t('clinicalPortal')}</span>
          <h1>{p.section === 'Priority Cases' ? t('titlePriority') : p.section === 'Patients' ? t('titleRegistry') : p.section === 'Screening Analytics' ? t('titleAnalytics') : p.section === 'District Map' ? t('titleSurveillance') : p.section === 'Referrals' ? t('titleReferrals') : t('titleClinical')}</h1>
        </div>
        <div className="portal-actions">
          <button className="outline-button" onClick={() => p.notify(t('reportExported'))}><Download size={15} /> {t('exportReport')}</button>
          <button className="avatar" aria-label={t('openLogoutConfirm')} onClick={p.requestLogout}>{t('initialsDoctor')}</button>
        </div>
      </header>
      {p.section === 'Priority Cases' ? <Queue {...p} /> :
        p.section === 'Patients' ? <PatientRegistry {...p} /> :
          p.section === 'Screening Analytics' ? <ScreeningAnalytics {...p} /> :
            p.section === 'District Map' ? <AnalyticsView {...p} /> :
              p.section === 'Referrals' ? <ReferralManagement {...p} /> :
                <Dashboard {...p} />}
    </main>
  </>
}

function Metric({ label, value, delta, icon: Icon, tone }: any) {
  return <button className="metric-card card" type="button"><div className={`metric-icon ${tone || ''}`}><Icon size={18} /></div><span>{label}</span><strong>{value}</strong><small>{delta}</small></button>
}

function pctLabel(count: number, total: number) {
  if (total === 0) return '0%'
  return `${((count / total) * 100).toFixed(1)}%`
}

function Dashboard(p: any) {
  const { t, tf, risk } = useLang()
  const total = p.patients.length
  const high = p.patients.filter((x: Patient) => x.risk === 'High').length
  const moderate = p.patients.filter((x: Patient) => x.risk === 'Moderate').length
  const low = p.patients.filter((x: Patient) => x.risk === 'Low').length

  return <div className="portal-content">
    <div className="metrics-row">
      <Metric label={t('totalScreened')} value={total.toLocaleString()} delta={t('sessionRecordsNote')} icon={Users} />
      <Metric label={t('highRisk')} value={high.toLocaleString()} delta={tf('ofTotal', { p: pctLabel(high, total) })} icon={AlertTriangle} tone="red" />
      <Metric label={t('moderateRisk')} value={moderate.toLocaleString()} delta={tf('ofTotal', { p: pctLabel(moderate, total) })} icon={Activity} tone="amber" />
      <Metric label={t('lowRisk')} value={low.toLocaleString()} delta={tf('ofTotal', { p: pctLabel(low, total) })} icon={Check} tone="green" />
    </div>
    <div className="portal-grid">
      <Card className="chart-card">
        <div className="card-heading"><div><span className="eyebrow">{t('currentCohort')}</span><h3>{t('screeningActivity')}</h3></div><LineChart /></div>
        {total > 0 ? (
          <div className="risk-distribution">
            <div className="risk-bar-row"><span>{risk('High')}</span><i className="red-bar" style={{ width: pctLabel(high, total) }} /><b>{high}</b></div>
            <div className="risk-bar-row"><span>{risk('Moderate')}</span><i className="amber-bar" style={{ width: pctLabel(moderate, total) }} /><b>{moderate}</b></div>
            <div className="risk-bar-row"><span>{risk('Low')}</span><i className="green-bar" style={{ width: pctLabel(low, total) }} /><b>{low}</b></div>
          </div>
        ) : (
          <p className="muted empty-chart-msg">{t('noActivityYet')}</p>
        )}
      </Card>
      <Card className="distribution-card">
        <div className="card-heading"><div><span className="eyebrow">{t('currentCohort')}</span><h3>{t('oaRiskDistribution')}</h3></div><BarChart3 /></div>
        <div className="donut-wrap">
          <div className="donut">
            <strong>{total.toLocaleString()}</strong>
            <span>{t('screened')}</span>
          </div>
          <div className="legend">
            <span>{risk('Low')} <b>{pctLabel(low, total)}</b></span>
            <span>{risk('Moderate')} <b>{pctLabel(moderate, total)}</b></span>
            <span>{risk('High')} <b>{pctLabel(high, total)}</b></span>
          </div>
        </div>
      </Card>
    </div>
    <div className="section-title portal-section">
      <h2>{t('priorityCasesHeading')}</h2>
      <button className="text-button" onClick={() => p.setSection('Priority Cases')}>{t('viewQueue')} <ArrowRight size={15} /></button>
    </div>
    <QueueTable {...p} />
  </div>
}

function QueueTable(p: any) {
  const { t, tf, status, risk, district } = useLang()
  const [query, setQuery] = useState('')
  const rows = p.patients.filter((x: Patient) => x.risk === 'High' && x.name.toLowerCase().includes(query.toLowerCase()))
  return <Card className="queue-card">
    <div className="table-toolbar">
      <div className="search-box"><Search size={15} /><input placeholder={t('searchPatientsShort')} aria-label={t('searchPatientsShort')} value={query} onChange={(e) => setQuery(e.target.value)} /></div>
      <Badge risk="High">{tf('highRiskCount', { n: rows.length })}</Badge>
    </div>
    <div className="table-wrap">
      <table>
        <thead><tr><th>{t('colPatient')}</th><th>{t('colAge')}</th><th>{t('colDistrict')}</th><th>{t('colRiskScore')}</th><th>{t('colROM')}</th><th>{t('colGait')}</th><th>{t('colStatus')}</th><th /></tr></thead>
        <tbody>
          {rows.map((x: Patient) => (
            <tr key={x.id}>
              <td><strong>{x.name}</strong><small>{x.village || '—'}</small></td>
              <td>{x.age ?? '—'}</td>
              <td>{x.district ? district(x.district) : '—'}</td>
              <td><span className="table-score risk-high">{x.score}</span></td>
              <td>{x.rom}</td>
              <td>{x.gait}</td>
              <td><Badge risk={x.risk}>{status(x.status)}</Badge></td>
              <td><button className="review-button" onClick={() => { p.setSelected(x); p.setSection('Patients') }}>{t('reviewBtn')}</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <div className="empty-state">{t('noPatientsToReview')}</div>}
    </div>
  </Card>
}

function Queue(p: any) {
  const { t, tf } = useLang()
  const highCount = p.patients.filter((x: Patient) => x.risk === 'High').length
  return <div className="portal-content">
    <div className="queue-callout">
      <AlertTriangle size={20} />
      <div><strong>{tf('needClinicalReview', { n: highCount })}</strong><span>{t('sessionRecordsNote')}</span></div>
      <Badge risk="High">{riskLabelFallback(highCount, t)}</Badge>
    </div>
    <QueueTable {...p} />
    <div className="saved-screenings-spacer">
      <SavedScreeningsSection
        records={p.savedScreenings}
        loading={p.screeningsLoading}
        error={p.screeningsError}
        onRefresh={() => { void p.fetchSavedScreenings() }}
      />
    </div>
  </div>
}

const riskLabelFallback = (count: number, t: (key: Key) => string) =>
  count > 0 ? t('actionRecommended') : t('noScreeningsYet')

function PatientRegistry(p: any) {
  const { t, riskPhrase, occupation } = useLang()
  const total = p.patients.length
  const needsReview = p.patients.filter((x: Patient) => x.risk === 'High' || x.status === 'Needs review').length
  const syncedCount = p.patients.filter((x: Patient) => x.status === 'Synced').length
  const syncedPct = total > 0 ? pctLabel(syncedCount, total) : '—'
  const selectedPatient: Patient | null = p.selected
  const shapItems = selectedPatient?.aiResult?.shap_contributions ?? []

  return <div className="portal-content">
    <div className="registry-summary">
      <Card><Users size={19} /><strong>{total.toLocaleString()}</strong><span>{t('registeredPatients')}</span></Card>
      <Card><Activity size={19} /><strong>{needsReview}</strong><span>{t('awaitingFollowUp')}</span></Card>
      <Card><Cloud size={19} /><strong>{syncedPct}</strong><span>{t('recordsSynced')}</span></Card>
    </div>
    <QueueTable {...p} />
    <div className="saved-screenings-spacer">
      <SavedScreeningsSection
        records={p.savedScreenings}
        loading={p.screeningsLoading}
        error={p.screeningsError}
        onRefresh={() => { void p.fetchSavedScreenings() }}
      />
    </div>
    {selectedPatient && (
      <Card className="clinical-drawer">
        <button aria-label={t('close')} onClick={() => p.setSelected(null)}><X size={17} /></button>
        <span className="eyebrow">{t('clinicalCaseReview')}</span>
        <h2>{selectedPatient.name}</h2>
        <div className="case-risk">
          <Badge risk={selectedPatient.risk}>{riskPhrase(selectedPatient.risk)}</Badge>
          <strong>{selectedPatient.score}<small>/100</small></strong>
        </div>
        <div className="case-details">
          <span>{t('age')} <b>{selectedPatient.age ?? '—'}</b></span>
          <span>{t('bmi')} <b>{selectedPatient.bmi != null ? selectedPatient.bmi.toFixed(1) : '—'}</b></span>
          <span>{t('occupation')} <b>{selectedPatient.occupation ? occupation(selectedPatient.occupation) : '—'}</b></span>
          <span>{t('womacNormalized')} <b>{selectedPatient.womacNormalized}/96</b></span>
        </div>
        <h3>{t('whyFlagged')}</h3>
        {shapItems.length > 0 ? (
          shapItems.map((s) => {
            const pct = Math.min(100, Math.abs(Number(s.impact_pct ?? 0)))
            return (
              <div className="explain" key={s.feature}>
                <span>{humanizeKey(s.feature)}</span>
                <div><i style={{ width: `${pct}%`, backgroundColor: RISK_COLORS[selectedPatient.risk].color }} /></div>
                <b>{s.impact != null ? String(s.impact) : `${roundNum(pct)}%`}</b>
              </div>
            )
          })
        ) : (
          <p className="muted">{t('noFlaggedFactors')}</p>
        )}
        <p className="insight"><Sparkles size={16} /> {t('drawerInsight')}</p>
        <div className="drawer-actions">
          <button
            className="primary-button"
            onClick={() => { p.createReferralFromPatient(selectedPatient); p.notify(t('referralAdded')) }}
          >
            {t('createReferral')} <ArrowRight size={15} />
          </button>
          <button
            className="outline-button"
            onClick={() => {
              p.setPatients((old: Patient[]) => old.map((pt) => pt.id === selectedPatient.id ? { ...pt, status: 'Synced' } : pt))
              p.setSelected({ ...selectedPatient, status: 'Synced' })
              p.notify(t('patientMarkedReviewed'))
            }}
          >
            {t('markReviewed')}
          </button>
        </div>
      </Card>
    )}
  </div>
}

function ScreeningAnalytics(p: any) {
  const { t, tf, risk, period: periodLabel, district: districtName } = useLang()
  const [period, setPeriod] = useState('90 days')
  const [riskFilter, setRisk] = useState('All')
  const [district, setDistrict] = useState('all')
  const records = p.patients.filter((x: Patient) => (riskFilter === 'All' || x.risk === riskFilter) && (district === 'all' || x.district === district))
  const counts = {
    Low: records.filter((x: Patient) => x.risk === 'Low').length,
    Moderate: records.filter((x: Patient) => x.risk === 'Moderate').length,
    High: records.filter((x: Patient) => x.risk === 'High').length,
  }
  const districtIds = Array.from(new Set<string>(p.patients.map((x: Patient) => x.district).filter(Boolean)))

  return <div className="portal-content">
    <div className="analytics-toolbar">
      <div><span className="eyebrow">{t('currentCohort')}</span><h2>{t('screeningPerformance')}</h2></div>
      <div className="analytics-filters">
        <select aria-label={t('timePeriod')} value={period} onChange={(e) => setPeriod(e.target.value)}>
          {['30 days', '90 days', '12 months'].map((x) => <option key={x} value={x}>{periodLabel(x)}</option>)}
        </select>
        <select aria-label={t('district')} value={district} onChange={(e) => setDistrict(e.target.value)}>
          <option value="all">{t('allDistricts')}</option>
          {districtIds.map((x) => <option key={x} value={x}>{districtName(x)}</option>)}
        </select>
        <select aria-label={t('riskWord')} value={riskFilter} onChange={(e) => setRisk(e.target.value)}>
          <option value="All">{t('all')}</option>
          <option value="Low">{risk('Low')}</option>
          <option value="Moderate">{risk('Moderate')}</option>
          <option value="High">{risk('High')}</option>
        </select>
      </div>
    </div>
    <div className="metrics-row">
      <Metric label={t('filteredScreenings')} value={records.length} delta={tf('periodView', { period: periodLabel(period) })} icon={Activity} />
      <Metric label={t('highRisk')} value={counts.High} delta={t('needsReview')} icon={AlertTriangle} tone="red" />
      <Metric label={t('moderateRisk')} value={counts.Moderate} delta={t('monitorClosely')} icon={Activity} tone="amber" />
      <Metric label={t('lowRisk')} value={counts.Low} delta={t('routineFollowUp')} icon={Check} tone="green" />
    </div>
    <div className="analytics-grid">
      <Card className="chart-card">
        <div className="card-heading"><div><span className="eyebrow">{t('filteredCohort')}</span><h3>{t('activityTrend')}</h3></div><LineChart /></div>
        {records.length > 0 ? (
          <div className="risk-distribution">
            {records.slice(0, 6).map((r: Patient) => (
              <div className="risk-bar-row" key={r.id}>
                <span>{firstName(r.name)}</span>
                <i style={{ width: `${Math.max(2, Math.min(100, r.score))}%`, backgroundColor: RISK_COLORS[r.risk].color }} />
                <b>{r.score}</b>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted empty-chart-msg">{t('noActivityYet')}</p>
        )}
      </Card>
      <Card className="distribution-card">
        <div className="card-heading"><div><span className="eyebrow">{t('filteredCohort')}</span><h3>{t('riskDistribution')}</h3></div><BarChart3 /></div>
        <div className="risk-distribution">
          <div className="risk-bar-row"><span>{risk('High')}</span><i className="red-bar" style={{ width: pctLabel(counts.High, records.length) }} /><b>{counts.High}</b></div>
          <div className="risk-bar-row"><span>{risk('Moderate')}</span><i className="amber-bar" style={{ width: pctLabel(counts.Moderate, records.length) }} /><b>{counts.Moderate}</b></div>
          <div className="risk-bar-row"><span>{risk('Low')}</span><i className="green-bar" style={{ width: pctLabel(counts.Low, records.length) }} /><b>{counts.Low}</b></div>
        </div>
      </Card>
    </div>
    <Card className="analytics-table-card">
      <div className="card-heading"><div><span className="eyebrow">{t('districtBreakdown')}</span><h3>{t('coverageAndRisk')}</h3></div><Badge>{tf('recordsCount', { n: records.length })}</Badge></div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t('colDistrict')}</th><th>{t('colScreened')}</th><th>{t('colHighRisk')}</th><th>{t('colAvgScore')}</th></tr></thead>
          <tbody>
            {districtIds.map((id) => {
              const rows = records.filter((x: Patient) => x.district === id)
              const avg = rows.length ? `${Math.round(rows.reduce((sum: number, x: Patient) => sum + x.score, 0) / rows.length)}/100` : '—'
              return <tr key={id}>
                <td><strong>{districtName(id)}</strong></td>
                <td>{rows.length}</td>
                <td><Badge risk="High">{rows.filter((x: Patient) => x.risk === 'High').length}</Badge></td>
                <td>{avg}</td>
              </tr>
            })}
          </tbody>
        </table>
        {districtIds.length === 0 && <div className="empty-state">{t('noScreeningsYet')}</div>}
      </div>
    </Card>
  </div>
}

function ReferralManagement(p: any) {
  const { t, tf, risk, referral, district, date } = useLang()
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('All')
  const rows = p.referrals.filter((x: Referral) => (statusFilter === 'All' || x.referralStatus === statusFilter) && nameDistrictText(x).includes(query.toLowerCase()))
  const statuses: Array<Referral['referralStatus']> = ['Pending', 'In review', 'Completed']
  return <div className="portal-content">
    <div className="page-heading">
      <div><span className="eyebrow">{tf('careCoordination', { n: p.referrals.length })}</span><h2>{t('referralMgmtHeading')}</h2><p className="muted">{t('trackHandoffs')}</p></div>
      <button className="primary-button" onClick={() => p.setSection('Priority Cases')}><Plus size={16} /> {t('newReferral')}</button>
    </div>
    <div className="registry-summary">
      <Card><Send size={19} /><strong>{p.referrals.length}</strong><span>{t('totalReferrals')}</span></Card>
      <Card><AlertTriangle size={19} /><strong>{p.referrals.filter((x: Referral) => x.referralStatus === 'Pending').length}</strong><span>{t('pendingReview')}</span></Card>
      <Card><Check size={19} /><strong>{p.referrals.filter((x: Referral) => x.referralStatus === 'Completed').length}</strong><span>{t('refCompleted')}</span></Card>
    </div>
    <Card className="referral-card">
      <div className="table-toolbar">
        <div className="search-box"><Search size={15} /><input placeholder={t('searchReferrals')} aria-label={t('searchReferrals')} value={query} onChange={(e) => setQuery(e.target.value)} /></div>
        <select aria-label={t('colStatus')} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="All">{t('all')}</option>
          {statuses.map((x) => <option key={x} value={x}>{referral(x)}</option>)}
        </select>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t('colPatient')}</th><th>{t('colDistrict')}</th><th>{t('colRisk')}</th><th>{t('colReferredOn')}</th><th>{t('colStatus')}</th><th /></tr></thead>
          <tbody>
            {rows.map((x: Referral) => (
              <tr key={x.id}>
                <td><strong>{x.name}</strong><small>{x.age != null ? tf('ageYears', { n: x.age }) : '—'}{x.village ? ` · ${x.village}` : ''}</small></td>
                <td>{x.district ? district(x.district) : '—'}</td>
                <td><Badge risk={x.risk}>{risk(x.risk)}</Badge></td>
                <td>{x.referredOn ? date(x.referredOn) : '—'}</td>
                <td>
                  <select
                    className="status-select"
                    aria-label={t('colStatus')}
                    value={x.referralStatus}
                    onChange={(e) => p.setReferrals((old: Referral[]) => old.map((item) => item.id === x.id ? { ...item, referralStatus: e.target.value as Referral['referralStatus'] } : item))}
                  >
                    {statuses.map((s) => <option key={s} value={s}>{referral(s)}</option>)}
                  </select>
                </td>
                <td><button className="review-button" onClick={() => { p.setSelected(x); p.setSection('Patients') }}>{t('reviewBtn')}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <div className="empty-state">{p.referrals.length === 0 ? t('noReferralsYet') : t('noReferrals')}</div>}
      </div>
    </Card>
  </div>
}

function AnalyticsView(p: any) {
  const { t, tf, district } = useLang()
  const [selectedDistrict, setSelectedDistrict] = useState<string>(DISTRICTS[0].id)
  const mapDistricts = [['s1', 'beed'], ['s2', 'kolhapur'], ['s3', 'gadchiroli'], ['s4', 'yavatmal'], ['s5', 'solapur'], ['s6', 'ratnagiri'], ['s7', 'nandurbar']]
  const rows = p.patients.filter((x: Patient) => x.district === selectedDistrict)
  const total = rows.length
  const high = rows.filter((x: Patient) => x.risk === 'High').length
  const moderate = rows.filter((x: Patient) => x.risk === 'Moderate').length
  const low = rows.filter((x: Patient) => x.risk === 'Low').length

  return <div className="portal-content">
    <div className="analytics-filters">
      <select aria-label={t('district')} value={selectedDistrict} onChange={(e) => setSelectedDistrict(e.target.value)}>
        {DISTRICTS.map((d) => <option key={d.id} value={d.id}>{district(d.id)}</option>)}
      </select>
    </div>
    <div className="analytics-grid">
      <Card className="map-card">
        <div className="card-heading"><div><span className="eyebrow">{t('currentCohort')}</span><h3>{t('districtSurveillance')}</h3></div><MapPin /></div>
        <div className="map-visual">
          <div className="map-shape">
            {mapDistricts.map(([cls, id]) => (
              <button key={id} className={`state ${cls}`} onClick={() => setSelectedDistrict(id)}>{district(id)}</button>
            ))}
          </div>
        </div>
      </Card>
      <Card className="district-card">
        <span className="eyebrow">{t('selectedDistrict')}</span>
        <h3>{district(selectedDistrict)}</h3>
        <div className="district-number">{total.toLocaleString()} <small>{t('screened')}</small></div>
        {total > 0 ? (
          <div className="district-bars">
            <div><span>{t('highRisk')} <b>{pctLabel(high, total)}</b></span><i className="red-bar" style={{ width: pctLabel(high, total) }} /></div>
            <div><span>{t('moderateRisk')} <b>{pctLabel(moderate, total)}</b></span><i className="amber-bar" style={{ width: pctLabel(moderate, total) }} /></div>
            <div><span>{t('lowRisk')} <b>{pctLabel(low, total)}</b></span><i className="green-bar" style={{ width: pctLabel(low, total) }} /></div>
          </div>
        ) : (
          <p className="muted empty-chart-msg">{t('noDataForDistrict')}</p>
        )}
        <button className="primary-button full" onClick={() => p.notify(tf('districtDetailSelected', { district: district(selectedDistrict) }))}>{t('openDistrictDetail')} <ArrowRight size={15} /></button>
      </Card>
    </div>
  </div>
}

export { Brand }
