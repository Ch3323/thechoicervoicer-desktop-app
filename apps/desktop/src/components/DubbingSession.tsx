import { reportError } from '@/lib/error-toast'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from 'react'
import { ListFilter, RefreshCw, X } from 'lucide-react'
import {
  buildAudioTimeline,
  createVoiceEffect,
  dialoguePreviewRange,
  dialogueMatchesRoles,
  RECORDING_LEAD_IN_SECONDS,
  RECORDING_TAIL_SECONDS,
  type DialoguePreviewRange,
  type DubPack,
  type DubbingProject,
  type RecordingTake,
  type VoiceEffect,
  type WaveformSnapshot,
} from '@studio/shared'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { RecordingStudio } from '@/components/RecordingStudio'
import { AudioLevelMeter } from '@/components/AudioLevelMeter'
import { OverlapWaveform } from '@/components/OverlapWaveform'
import { PackThumbnail } from '@/components/PackThumbnail'
import { WatchDubDialog } from '@/components/WatchDubDialog'
import { VoiceEffectsPanel } from '@/components/VoiceEffectsPanel'
import {
  appendLiveSample,
  newLiveTakeWaveform,
  type LiveTakeWaveform,
} from '@/lib/live-waveform'
import { formatCueTime } from '@/lib/format-cue-time'

const originalVoiceEffect = createVoiceEffect('original')

type RecordingActions = Pick<
  ComponentProps<typeof RecordingStudio>,
  | 'onSaveTake'
  | 'onUpdateTakeGain'
  | 'onResolveTakeUrl'
  | 'onResolveEffectTakeUrl'
>

type SessionResources = {
  preview: (packId: string) => Promise<string>
  asset: (packId: string, assetRef: string) => Promise<string>
  waveform?: ComponentProps<typeof OverlapWaveform>['loadWaveform']
}

const localResources: SessionResources = {
  preview: (packId) => window.studio.getPreviewUrl(packId),
  asset: (packId, assetRef) => window.studio.getAssetUrl(packId, assetRef),
}

function reloadUrl(url: string, reloadVersion: number) {
  if (!url || !reloadVersion) return url
  const resource = new URL(url)
  resource.searchParams.set('reload', String(reloadVersion))
  return resource.href
}

export function DubbingSession({
  embedded = false,
  pack,
  project,
  takes,
  resources = localResources,
  mediaAvailable = true,
  roomProject,
  recordingActions,
  canRecordDialogue,
  unavailableRoles = [],
  rolesBusy = false,
  onToggleRole,
  onSaveVoiceEffect,
  onTakesChanged,
}: {
  embedded?: boolean
  pack: DubPack
  project: DubbingProject
  takes: RecordingTake[]
  resources?: SessionResources
  mediaAvailable?: boolean
  roomProject?: DubbingProject
  recordingActions?: RecordingActions
  canRecordDialogue?: (dialogueId: string) => boolean
  unavailableRoles?: string[]
  rolesBusy?: boolean
  onToggleRole: (roleId: string, enabled: boolean) => Promise<void>
  onSaveVoiceEffect: (dialogueId: string, effect: VoiceEffect) => Promise<void>
  onTakesChanged?: () => Promise<void>
}) {
  const MainElement = embedded ? 'div' : 'main'
  const videoRef = useRef<HTMLVideoElement>(null)
  const audioRef = useRef<HTMLAudioElement>(null)
  const rolesDialogRef = useRef<HTMLDialogElement>(null)
  const playheadFrameRef = useRef<number | null>(null)
  const takePlayheadRef = useRef(0)
  const recordingFrameRef = useRef<number | null>(null)
  const effectSaveRef = useRef<Promise<void>>(Promise.resolve())
  const previewRangeRef = useRef<DialoguePreviewRange | null>(null)
  const waveformDurationRef = useRef<{ ref: string; seconds: number } | null>(
    null,
  )
  const previewModeRef = useRef<
    'source' | 'finished' | 'capture' | 'take' | 'finishing-take' | null
  >(null)
  const [meterMode, setMeterMode] = useState<
    'source' | 'capture' | 'take' | null
  >(null)
  function setPreviewMode(mode: 'source' | 'capture' | 'take' | null) {
    previewModeRef.current = mode
    setMeterMode(mode)
  }
  const roles = project.enabledCharacterIds
  const firstAssigned = pack.dialogues.find((dialogue) =>
    dialogueMatchesRoles(dialogue, roles),
  )
  const [selectedId, setSelectedId] = useState(
    () => firstAssigned?.id ?? pack.dialogues[0]?.id,
  )
  const rolesKey = JSON.stringify([...roles].sort())
  const [previousRolesKey, setPreviousRolesKey] = useState(rolesKey)
  const [reloadVersion, setReloadVersion] = useState(0)
  const [recordingActive, setRecordingActive] = useState(false)
  const [updatingRoles, setUpdatingRoles] = useState(false)
  const [effectOverrides, setEffectOverrides] = useState<
    Record<string, VoiceEffect>
  >({})
  const [previousVoiceEffects, setPreviousVoiceEffects] = useState(
    project.voiceEffects,
  )
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [audioAsset, setAudioAsset] = useState<{
    ref: string
    url: string
  } | null>(null)
  const [imageAsset, setImageAsset] = useState<{
    ref: string
    url: string
  } | null>(null)
  const [duration, setDuration] = useState(0)
  const [videoReady, setVideoReady] = useState(false)
  const [audioReady, setAudioReady] = useState(false)
  const [sampleDuration, setSampleDuration] = useState<{
    ref: string
    seconds: number
  } | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [playbackSeconds, setPlaybackSeconds] = useState(
    () =>
      firstAssigned?.timestampSeconds ??
      pack.dialogues[0]?.timestampSeconds ??
      0,
  )
  const [liveTake, setLiveTake] = useState<LiveTakeWaveform | null>(null)
  const [meterSnapshot, setMeterSnapshot] = useState<{
    dialogueId: string
    snapshot: WaveformSnapshot
  } | null>(null)
  const [liveLevel, setLiveLevel] = useState(0)
  const [onlyMyRoles, setOnlyMyRoles] = useState(false)
  const [characterFilter, setCharacterFilter] = useState('')
  const [previewUnavailable, setPreviewUnavailable] = useState(false)
  const [watchOpen, setWatchOpen] = useState(false)
  const [playOriginalDuringRecording, setPlayOriginalDuringRecording] =
    useState(false)
  const [playClipVideo, setPlayClipVideo] = useState(true)
  const [fastMode, setFastMode] = useState(false)
  const [showClips, setShowClips] = useState(true)

  const selected = pack.dialogues.find((dialogue) => dialogue.id === selectedId)
  if (rolesKey !== previousRolesKey) {
    setPreviousRolesKey(rolesKey)
    if (characterFilter && !roles.includes(characterFilter))
      setCharacterFilter('')
    if (selected && !dialogueMatchesRoles(selected, roles))
      setSelectedId(firstAssigned?.id ?? pack.dialogues[0]?.id)
  }

  if (project.voiceEffects !== previousVoiceEffects) {
    setPreviousVoiceEffects(project.voiceEffects)
    const saved = Object.entries(effectOverrides).filter(
      ([id, effect]) =>
        JSON.stringify(project.voiceEffects?.[id]) === JSON.stringify(effect),
    )
    if (saved.length) {
      const remaining = { ...effectOverrides }
      for (const [id] of saved) delete remaining[id]
      setEffectOverrides(remaining)
    }
  }
  const voiceEffect = selected
    ? (effectOverrides[selected.id] ??
      project.voiceEffects?.[selected.id] ??
      originalVoiceEffect)
    : originalVoiceEffect
  const canRecord = selected && (canRecordDialogue?.(selected.id) ?? true)

  const packId = pack.id
  useEffect(() => {
    if (!mediaAvailable) return
    let active = true
    resources.preview(packId).then(
      (url) => {
        if (!active) return
        setPreviewUnavailable(false)
        setPreviewUrl(reloadUrl(url, reloadVersion))
      },
      (reason) => {
        if (!active) return
        setPreviewUnavailable(true)
        reportError(reason, 'The video preview is unavailable.')
      },
    )
    return () => {
      active = false
    }
  }, [mediaAvailable, packId, reloadVersion, resources])

  const selectedPackIndex = pack.dialogues.findIndex(
    (dialogue) => dialogue.id === selectedId,
  )
  const previousAssigned =
    selectedPackIndex > 0
      ? pack.dialogues
          .slice(0, selectedPackIndex)
          .reverse()
          .find(
            (dialogue) =>
              dialogueMatchesRoles(dialogue, project.enabledCharacterIds) &&
              (!characterFilter ||
                dialogue.characterIds.includes(characterFilter)),
          )
      : undefined
  const nextAssigned = pack.dialogues
    .slice(selectedPackIndex + 1)
    .find(
      (dialogue) =>
        dialogueMatchesRoles(dialogue, project.enabledCharacterIds) &&
        (!characterFilter || dialogue.characterIds.includes(characterFilter)),
    )
  const previewRange = useMemo(
    () =>
      selected
        ? dialoguePreviewRange(
            selected,
            duration,
            sampleDuration?.ref === selected.sourceRef
              ? sampleDuration.seconds
              : undefined,
          )
        : null,
    [selected, duration, sampleDuration],
  )
  const handleSourceDuration = useCallback(
    (seconds: number) => {
      if (selected) {
        const value = { ref: selected.sourceRef, seconds }
        waveformDurationRef.current = value
        setSampleDuration(value)
        if (previewModeRef.current === 'finished')
          setPlaybackSeconds(selected.timestampSeconds + seconds)
      }
    },
    [selected],
  )
  const meterDialogueId = selected?.id
  const handleMeterSnapshot = useCallback(
    (snapshot: WaveformSnapshot) => {
      if (meterDialogueId)
        setMeterSnapshot({ dialogueId: meterDialogueId, snapshot })
    },
    [meterDialogueId],
  )
  const selectedTakeForMeter = takes.find(
    (take) => take.dialogueId === meterDialogueId && take.selected,
  )
  const meterData =
    meterSnapshot && meterSnapshot.dialogueId === meterDialogueId
      ? meterSnapshot.snapshot
      : null
  const meterPeaks =
    meterMode === 'source'
      ? meterData?.original
      : meterMode === 'take'
        ? meterData?.take
        : null
  const meterIndex =
    meterData && selected
      ? Math.floor(
          ((playbackSeconds -
            selected.timestampSeconds -
            meterData.windowStartSeconds) /
            meterData.windowSeconds) *
            (meterPeaks?.length ?? 0),
        )
      : -1
  const meterAmplitude =
    meterMode === 'capture' ? liveLevel : (meterPeaks?.[meterIndex] ?? 0)
  const meterGain =
    meterMode === 'take' ? 10 ** ((selectedTakeForMeter?.gainDb ?? 0) / 20) : 1
  const meterDb =
    meterAmplitude > 0 ? 20 * Math.log10(meterAmplitude * meterGain) : -60

  useEffect(
    () => () => {
      if (playheadFrameRef.current !== null)
        cancelAnimationFrame(playheadFrameRef.current)
      if (recordingFrameRef.current !== null)
        cancelAnimationFrame(recordingFrameRef.current)
    },
    [],
  )

  useEffect(() => {
    if (!previewModeRef.current) previewRangeRef.current = previewRange
    const video = videoRef.current
    if (
      !previewModeRef.current &&
      video &&
      previewRange &&
      video.currentTime > previewRange.endSeconds
    ) {
      video.pause()
      audioRef.current?.pause()
      video.currentTime = previewRange.endSeconds
      setIsPlaying(false)
    }
  }, [previewRange])
  const sourceRef = selected?.sourceRef
  const imageRef = selected?.imageRef
  useEffect(() => {
    if (!mediaAvailable || !sourceRef) return
    let active = true
    resources.asset(packId, sourceRef).then(
      (url) => {
        if (active)
          setAudioAsset({ ref: sourceRef, url: reloadUrl(url, reloadVersion) })
      },
      (reason) => {
        if (active)
          reportError(reason, 'Original dialogue audio is unavailable.')
      },
    )
    if (imageRef) {
      resources.asset(packId, imageRef).then(
        (url) => {
          if (active)
            setImageAsset({ ref: imageRef, url: reloadUrl(url, reloadVersion) })
        },
        (reason) => {
          if (active) reportError(reason, 'The dialogue image is unavailable.')
        },
      )
    }
    return () => {
      active = false
    }
  }, [mediaAvailable, packId, sourceRef, imageRef, reloadVersion, resources])

  const audioUrl =
    mediaAvailable && audioAsset && audioAsset.ref === sourceRef
      ? audioAsset.url
      : null
  const imageUrl =
    mediaAvailable && imageAsset && imageAsset.ref === imageRef
      ? imageAsset.url
      : null

  const visibleDialogues = useMemo(() => {
    return pack.dialogues.filter((dialogue) =>
      characterFilter
        ? dialogue.characterIds.includes(characterFilter)
        : !onlyMyRoles ||
          dialogueMatchesRoles(dialogue, project.enabledCharacterIds),
    )
  }, [pack, project, onlyMyRoles, characterFilter])

  const timeline = useMemo(
    () => buildAudioTimeline(pack, project, takes),
    [pack, project, takes],
  )
  const watchProject = roomProject ?? project
  const watchContentVersion = JSON.stringify({
    takes,
    effects: watchProject.voiceEffects,
  })
  const dubReady =
    pack.dialogues.length > 0 &&
    timeline.placements.length === pack.dialogues.length

  const stopClip = useCallback(() => {
    const video = videoRef.current
    const audio = audioRef.current
    if (video && !video.paused) video.pause()
    if (audio && !audio.paused) audio.pause()
    previewModeRef.current = null
    setMeterMode(null)
    if (playheadFrameRef.current !== null)
      cancelAnimationFrame(playheadFrameRef.current)
    playheadFrameRef.current = null
    if (recordingFrameRef.current !== null)
      cancelAnimationFrame(recordingFrameRef.current)
    recordingFrameRef.current = null
    setIsPlaying(false)
  }, [])

  const cue = selected?.timestampSeconds ?? 0
  useEffect(() => {
    // Role changes can select a different clip while the old media is playing.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    stopClip()
    if (videoRef.current) videoRef.current.currentTime = cue
    setPlaybackSeconds(cue)
  }, [selectedId, cue, previewUrl, stopClip])

  function reloadPack() {
    if (recordingActive) return
    stopClip()
    setPreviewUrl(null)
    setPreviewUnavailable(false)
    setAudioAsset(null)
    setImageAsset(null)
    setVideoReady(false)
    setAudioReady(false)
    setDuration(0)
    setSampleDuration(null)
    waveformDurationRef.current = null
    setMeterSnapshot(null)
    setLiveTake(null)
    setReloadVersion((version) => version + 1)
  }

  const resolveTakeUrl = useCallback(
    async (takeId: string) =>
      reloadUrl(
        await (recordingActions?.onResolveTakeUrl ?? window.studio.getTakeUrl)(
          takeId,
        ),
        reloadVersion,
      ),
    [recordingActions, reloadVersion],
  )
  const resolveEffectTakeUrl = useCallback(
    async (
      dialogueId: string,
      takeId: string,
      effect: VoiceEffect,
      ...gain: [gainDb?: number]
    ) =>
      reloadUrl(
        await (recordingActions?.onResolveEffectTakeUrl
          ? recordingActions.onResolveEffectTakeUrl(
              dialogueId,
              takeId,
              effect,
              ...gain,
            )
          : window.studio.getEffectTakeUrl(
              project.id,
              dialogueId,
              takeId,
              effect,
              ...gain,
            )),
        reloadVersion,
      ),
    [recordingActions, project.id, reloadVersion],
  )

  function selectDialogue(id: string) {
    if (recordingActive) return
    const dialogue = pack.dialogues.find((item) => item.id === id)
    if (dialogue?.sourceRef !== sourceRef) setAudioReady(false)
    setSelectedId(id)
  }

  function startPlayheadLoop() {
    if (playheadFrameRef.current !== null)
      cancelAnimationFrame(playheadFrameRef.current)
    const frame = () => {
      const audio = audioRef.current
      if (previewModeRef.current !== 'source' || !audio || audio.paused) {
        playheadFrameRef.current = null
        return
      }
      updateSourcePlayhead(audio)
      playheadFrameRef.current = requestAnimationFrame(frame)
    }
    playheadFrameRef.current = requestAnimationFrame(frame)
  }

  function sourceClipEnd(fallbackEnd: number) {
    const waveform = waveformDurationRef.current
    return waveform && waveform.ref === sourceRef
      ? cue + waveform.seconds
      : fallbackEnd
  }

  function takeGuideEnd(fallbackEnd: number) {
    const sample = sampleDuration
    return sourceClipEnd(
      sample && sample.ref === sourceRef && Number.isFinite(sample.seconds)
        ? cue + sample.seconds
        : fallbackEnd,
    )
  }

  function updateSourcePlayhead(audio: HTMLAudioElement) {
    const range = previewRangeRef.current
    if (previewModeRef.current !== 'source' || !range) return
    setPlaybackSeconds(
      Math.min(
        range.startSeconds + audio.currentTime,
        sourceClipEnd(range.endSeconds),
      ),
    )
  }

  function continueTakePlayhead() {
    const from = takePlayheadRef.current
    previewModeRef.current = 'finishing-take'
    let startedAt: number | undefined
    const advance = (now: number) => {
      if (previewModeRef.current !== 'finishing-take') {
        playheadFrameRef.current = null
        return
      }
      startedAt ??= now
      const end = takeGuideEnd(from)
      const position = Math.min(end, from + (now - startedAt) / 1000)
      setPlaybackSeconds(position)
      const video = videoRef.current
      if (video) updateTakeVideo(video)
      if (position >= end && (!video || video.paused || video.ended)) {
        playheadFrameRef.current = null
        previewModeRef.current = 'finished'
        return
      }
      playheadFrameRef.current = requestAnimationFrame(advance)
    }
    playheadFrameRef.current = requestAnimationFrame(advance)
  }

  function finishClipPreview(mode: 'source' | 'take') {
    if (previewModeRef.current !== mode) return
    if (mode === 'take') {
      setMeterMode(null)
      continueTakePlayhead()
      return
    }
    const range = previewRangeRef.current
    stopClip()
    previewModeRef.current = 'finished'
    if (range) setPlaybackSeconds(sourceClipEnd(range.endSeconds))
  }

  function startRecordingPreRoll() {
    const video = videoRef.current
    if (!video || !selected) return
    setPreviewMode('capture')
    setLiveTake(newLiveTakeWaveform(selected.id))
    audioRef.current?.pause()
    video.pause()
    video.currentTime = selected.timestampSeconds
    const cue = selected.timestampSeconds
    // The waveform pre-roll can start before video time zero.
    setPlaybackSeconds(cue - RECORDING_LEAD_IN_SECONDS)
    const startedAt = performance.now()
    const advance = () => {
      setPlaybackSeconds(
        cue -
          RECORDING_LEAD_IN_SECONDS +
          Math.min(
            RECORDING_LEAD_IN_SECONDS,
            (performance.now() - startedAt) / 1000,
          ),
      )
      recordingFrameRef.current = requestAnimationFrame(advance)
    }
    if (recordingFrameRef.current !== null)
      cancelAnimationFrame(recordingFrameRef.current)
    recordingFrameRef.current = requestAnimationFrame(advance)
  }

  function startRecordingPreview() {
    const video = videoRef.current
    if (!video || !selected) return
    if (recordingFrameRef.current !== null)
      cancelAnimationFrame(recordingFrameRef.current)
    recordingFrameRef.current = null
    setPreviewMode('capture')
    const cue = selected.timestampSeconds
    const clipLength =
      sampleDuration?.ref === selected.sourceRef ? sampleDuration.seconds : 0
    previewRangeRef.current = {
      startSeconds: cue,
      endSeconds: Math.min(duration, cue + clipLength),
    }
    setPlaybackSeconds(cue)
    if (playOriginalDuringRecording && audioRef.current) {
      audioRef.current.currentTime = 0
      void audioRef.current
        .play()
        .catch((reason) =>
          reportError(reason, 'Original dialogue audio could not be played.'),
        )
    }
    if (playClipVideo)
      void video
        .play()
        .catch((reason) =>
          reportError(reason, 'Video preview could not be played.'),
        )
    const startedAt = performance.now()
    const advance = () => {
      setPlaybackSeconds(
        cue + Math.min(clipLength, (performance.now() - startedAt) / 1000),
      )
      recordingFrameRef.current = requestAnimationFrame(advance)
    }
    recordingFrameRef.current = requestAnimationFrame(advance)
  }

  function stopRecordingPreview(automatic: boolean) {
    if (recordingFrameRef.current !== null)
      cancelAnimationFrame(recordingFrameRef.current)
    recordingFrameRef.current = null
    stopClip()
    setLiveTake(null)
    if (automatic && selected) {
      const length =
        sampleDuration?.ref === selected.sourceRef ? sampleDuration.seconds : 0
      setPlaybackSeconds(selected.timestampSeconds + length)
    }
  }

  function sampleRecording(elapsedSeconds: number, amplitude: number) {
    if (!selected || sampleDuration?.ref !== selected.sourceRef) return
    setLiveTake((current) =>
      current?.dialogueId === selected.id
        ? appendLiveSample(
            current,
            elapsedSeconds + RECORDING_LEAD_IN_SECONDS,
            sampleDuration.seconds +
              RECORDING_LEAD_IN_SECONDS +
              RECORDING_TAIL_SECONDS,
            amplitude,
          )
        : current,
    )
  }

  function playTakePreview(take: RecordingTake): Promise<void> {
    const video = videoRef.current
    if (!video || !selected)
      return Promise.reject(new Error('Video preview is not ready.'))
    stopClip()
    const absoluteStart = selected.timestampSeconds + take.offsetSeconds
    const startSeconds = Math.max(0, absoluteStart)
    const remainingSeconds = Math.max(
      0,
      take.durationSeconds - Math.max(0, -absoluteStart),
    )
    if (remainingSeconds <= 0 || startSeconds >= duration)
      return Promise.reject(new Error('This take falls outside the video.'))
    const fallbackEnd = startSeconds + remainingSeconds
    const secondsToShow = Math.min(startSeconds, takeGuideEnd(fallbackEnd))
    setPreviewMode('take')
    previewRangeRef.current = {
      startSeconds: secondsToShow,
      endSeconds: fallbackEnd,
    }
    video.currentTime = secondsToShow
    takePlayheadRef.current = secondsToShow
    setPlaybackSeconds(takePlayheadRef.current)
    return secondsToShow < Math.min(duration, takeGuideEnd(fallbackEnd))
      ? video.play()
      : Promise.resolve()
  }

  function hearClip() {
    if (isPlaying) {
      stopClip()
      return
    }
    const video = videoRef.current
    const audio = audioRef.current
    const range = previewRange
    if (!video || !audio || !range || range.endSeconds <= range.startSeconds)
      return
    const sourceLength =
      selected && sampleDuration?.ref === selected.sourceRef
        ? sampleDuration.seconds
        : audio.duration
    const sourceEnd = range.startSeconds + sourceLength
    if (!Number.isFinite(sourceEnd) || sourceEnd <= range.startSeconds) return
    video.pause()
    audio.pause()
    if (video.currentTime !== range.startSeconds)
      video.currentTime = range.startSeconds
    if (audio.currentTime !== 0) audio.currentTime = 0
    const sourceRange = { ...range, endSeconds: sourceEnd }
    previewRangeRef.current = sourceRange
    setPreviewMode('source')
    setPlaybackSeconds(range.startSeconds)
    setIsPlaying(true)
    // Start both media elements directly in the user gesture. Muting the video
    // makes the source sample the only audible dialogue for this preview.
    const sourceIsCurrent = () =>
      previewModeRef.current === 'source' &&
      previewRangeRef.current === sourceRange
    const onPlaybackError = (reason: unknown) => {
      if (!sourceIsCurrent()) return
      stopClip()
      reportError(reason, 'Unable to play this clip.')
    }
    if (playClipVideo) void video.play().catch(onPlaybackError)
    void audio.play().then(
      () => {
        if (sourceIsCurrent()) startPlayheadLoop()
      },
      onPlaybackError,
    )
  }

  function updateTakeVideo(video: HTMLVideoElement) {
    const range = previewRangeRef.current
    if (!range) return
    const end = Math.min(video.duration, takeGuideEnd(range.endSeconds))
    if (video.currentTime >= end) {
      if (!video.paused) video.pause()
      if (video.currentTime !== end) video.currentTime = end
    }
  }

  function updatePlayback(video: HTMLVideoElement) {
    if (previewModeRef.current === 'finished') return
    if (
      previewModeRef.current === 'take' ||
      previewModeRef.current === 'finishing-take'
    ) {
      updateTakeVideo(video)
      return
    }
    if (previewModeRef.current === 'source') {
      const end = previewRangeRef.current?.endSeconds
      if (playClipVideo && end !== undefined && video.currentTime >= end) {
        video.pause()
        if (Math.abs(video.currentTime - end) > 0.02) video.currentTime = end
      }
      return
    }
    const range = previewModeRef.current
      ? previewRangeRef.current
      : previewRange
    if (!range) return
    if (video.currentTime >= range.endSeconds) {
      video.pause()
      if (Math.abs(video.currentTime - range.endSeconds) > 0.02)
        video.currentTime = range.endSeconds
    } else if (video.currentTime < range.startSeconds) {
      video.currentTime = range.startSeconds
    }
    if (previewModeRef.current === null)
      setPlaybackSeconds(
        Math.max(
          range.startSeconds,
          Math.min(video.currentTime, range.endSeconds),
        ),
      )
  }

  async function toggleRole(id: string) {
    setUpdatingRoles(true)
    try {
      await onToggleRole(id, !roles.includes(id))
    } catch (reason) {
      reportError(reason)
    } finally {
      setUpdatingRoles(false)
    }
  }

  function changeVoiceEffect(effect: VoiceEffect) {
    if (!selected || !canRecord) return
    if (
      previewModeRef.current === 'take' ||
      previewModeRef.current === 'finishing-take'
    )
      stopClip()
    const dialogueId = selected.id
    setEffectOverrides((current) => ({ ...current, [dialogueId]: effect }))
    const pending = effectSaveRef.current.then(() =>
      onSaveVoiceEffect(dialogueId, effect),
    )
    effectSaveRef.current = pending.then(
      () => undefined,
      () => undefined,
    )
    void pending.catch((reason: unknown) => {
      setEffectOverrides((current) => {
        if (current[dialogueId] !== effect) return current
        const remaining = { ...current }
        delete remaining[dialogueId]
        return remaining
      })
      reportError(reason)
    })
  }

  async function openWatchDub() {
    await effectSaveRef.current
    setWatchOpen(true)
  }

  function openRoles() {
    const dialog = rolesDialogRef.current
    if (dialog?.showModal) dialog.showModal()
    else dialog?.setAttribute('open', '')
    dialog?.focus()
  }

  function closeRoles() {
    const dialog = rolesDialogRef.current
    if (dialog?.close) dialog.close()
    else dialog?.removeAttribute('open')
  }

  return (
    <MainElement className="workspace-main pt-8">
      <div className="mb-7 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.18em] text-primary">
            VOICE PACK / RECORDING SESSION
          </p>
          <h1 className="mt-2 text-3xl font-semibold">{pack.metadata.title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {pack.dialogues.length} dialogue instances ·{' '}
            {pack.characters.length} characters ·{' '}
            {timeline
              ? timeline.requiredDialogueIds.length -
                timeline.missingDialogueIds.length
              : 0}
            /{timeline?.requiredDialogueIds.length ?? 0} assigned lines complete
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={recordingActive || !mediaAvailable}
          onClick={reloadPack}
        >
          <RefreshCw aria-hidden="true" /> Reload Pack
        </Button>
      </div>
      <div className="workspace-grid grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="workspace-primary space-y-6">
          <section className="flex items-stretch gap-3">
            <AudioLevelMeter levelDb={meterDb} />
            <div
              aria-label="Video player"
              className="workspace-monitor min-w-0 flex-1 overflow-hidden"
            >
              <div className="relative aspect-video w-full">
                {mediaAvailable && previewUrl ? (
                  <video
                    ref={videoRef}
                    className="absolute inset-0 h-full w-full object-contain"
                    src={previewUrl}
                    muted
                    playsInline
                    preload="metadata"
                    onLoadedMetadata={(event) => {
                      const video = event.currentTarget
                      setDuration(video.duration)
                      setVideoReady(true)
                      if (selected) {
                        previewRangeRef.current = dialoguePreviewRange(
                          selected,
                          video.duration,
                          sampleDuration?.ref === selected.sourceRef
                            ? sampleDuration.seconds
                            : undefined,
                        )
                        video.currentTime = selected.timestampSeconds
                        setPlaybackSeconds(selected.timestampSeconds)
                      }
                    }}
                    onTimeUpdate={(event) =>
                      updatePlayback(event.currentTarget)
                    }
                    onPause={() => {
                      if (previewModeRef.current === 'source') return
                      setIsPlaying(false)
                    }}
                    onEnded={() => {
                      if (
                        !previewModeRef.current ||
                        previewModeRef.current === 'capture'
                      )
                        stopClip()
                    }}
                    onError={() => {
                      setVideoReady(false)
                      reportError('Video preview could not be played.')
                    }}
                  />
                ) : (
                  <div className="flex h-full items-center justify-center bg-black px-6 text-center text-sm text-muted-foreground">
                    {previewUnavailable
                      ? 'Video preview unavailable'
                      : mediaAvailable
                        ? 'Preparing an MP4 preview from the source OGV…'
                        : 'Waiting for the local Dub Pack…'}
                  </div>
                )}
                {selected && (
                  <div className="pointer-events-none absolute left-4 top-4 z-10 rounded border border-white/25 bg-black/75 px-2.5 py-1.5 text-[10px] font-black uppercase tracking-wider text-white">
                    <span className="mr-2 inline-block size-1.5 rounded-full bg-rose-500 shadow-[0_0_8px_#f43f5e]" />
                    Cue{' '}
                    <span className="ml-2 text-amber-300">
                      {formatCueTime(playbackSeconds)}
                    </span>
                  </div>
                )}
                {selected && (
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black via-black/75 to-transparent px-5 pb-6 pt-16 text-center">
                    <div className="flex items-center justify-center gap-2">
                      {selected.characterIds.map((id) => (
                        <span
                          key={id}
                          className="bg-primary px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-primary-foreground"
                        >
                          {pack.characters.find(
                            (character) => character.id === id,
                          )?.name ?? id}
                        </span>
                      ))}
                    </div>
                    <p className="mt-2 text-lg font-black text-white [text-shadow:0_2px_7px_#000,0_0_12px_#000] sm:text-2xl">
                      {selected.caption || selected.sourceRef}
                    </p>
                    {imageUrl && (
                      <img
                        src={imageUrl}
                        alt="Dialogue artwork"
                        className="absolute bottom-4 right-4 max-h-12 max-w-12 rounded border border-white/20 object-contain"
                      />
                    )}
                  </div>
                )}
              </div>
              {audioUrl && (
                <audio
                  ref={audioRef}
                  key={audioUrl}
                  src={audioUrl}
                  preload="auto"
                  onLoadedMetadata={(event) => {
                    if (
                      waveformDurationRef.current?.ref !== selected!.sourceRef
                    )
                      setSampleDuration({
                        ref: selected!.sourceRef,
                        seconds: event.currentTarget.duration,
                      })
                    setAudioReady(true)
                  }}
                  onError={() => {
                    setAudioReady(false)
                    if (previewModeRef.current === 'source') stopClip()
                    reportError('Original dialogue audio could not be played.')
                  }}
                  onEnded={() => finishClipPreview('source')}
                  onTimeUpdate={(event) =>
                    updateSourcePlayhead(event.currentTarget)
                  }
                />
              )}
            </div>
          </section>
          {mediaAvailable && selected && (
            <OverlapWaveform
              key={`${reloadVersion}:${selected.id}:${takes.find((take) => take.dialogueId === selected.id && take.selected)?.id ?? 'none'}:${takes.find((take) => take.dialogueId === selected.id && take.selected)?.offsetSeconds ?? 0}`}
              projectId={project.id}
              dialogueId={selected.id}
              loadWaveform={resources.waveform}
              cueSeconds={selected.timestampSeconds}
              playbackSeconds={playbackSeconds}
              onSourceDuration={handleSourceDuration}
              onSnapshot={handleMeterSnapshot}
              liveTakePeaks={
                liveTake?.dialogueId === selected.id
                  ? liveTake.peaks
                  : undefined
              }
            />
          )}
          <section
            aria-label="Dialogue list"
            className="overflow-hidden rounded-lg border border-border bg-card"
            data-empty={
              showClips && visibleDialogues.length === 0 ? '' : undefined
            }
          >
            <div className="grid grid-cols-2 border-b border-border sm:grid-cols-[1.6fr_0.8fr_1fr_auto]">
              <div className="border-r border-border p-4">
                <p className="text-[10px] font-bold uppercase text-muted-foreground">
                  Progress
                </p>
                <div className="mt-3 flex items-center gap-3">
                  <div className="h-1.5 flex-1 bg-secondary">
                    <div
                      className="h-full bg-primary"
                      style={{
                        width: `${timeline?.requiredDialogueIds.length ? ((timeline.requiredDialogueIds.length - timeline.missingDialogueIds.length) / timeline.requiredDialogueIds.length) * 100 : 0}%`,
                      }}
                    />
                  </div>
                  <span className="text-xs font-bold text-primary">
                    {timeline
                      ? timeline.requiredDialogueIds.length -
                        timeline.missingDialogueIds.length
                      : 0}{' '}
                    / {timeline?.requiredDialogueIds.length ?? 0}
                  </span>
                </div>
              </div>
              <div className="border-r border-border p-4">
                <p className="text-[10px] font-bold uppercase text-muted-foreground">
                  Status
                </p>
                <p className="mt-3 text-xs font-semibold text-primary">
                  ●{' '}
                  {timeline?.missingDialogueIds.length === 0
                    ? 'Complete'
                    : 'In progress'}
                </p>
              </div>
              <div className="border-r border-border p-4">
                <p className="text-[10px] font-bold uppercase text-muted-foreground">
                  Updated
                </p>
                <p className="mt-3 text-xs text-primary">
                  {new Date(project.updatedAt).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowClips(!showClips)}
                className="flex items-center justify-center gap-2 bg-primary/10 px-4 text-[10px] font-black uppercase text-primary"
              >
                <ListFilter aria-hidden="true" className="size-4" />{' '}
                {showClips ? 'Hide clips' : 'Show clips'}
              </button>
            </div>
            {showClips && (
              <div className="p-3">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 px-1">
                  <div>
                    <h2 className="text-xs font-semibold text-muted-foreground">
                      Dialogue clips
                    </h2>
                    <p className="text-[10px] text-muted-foreground">
                      {visibleDialogues.length} clips shown
                    </p>
                  </div>
                </div>
                <div className="mb-3 flex items-center gap-2">
                  <Button
                    variant={onlyMyRoles ? 'secondary' : 'ghost'}
                    size="sm"
                    onClick={() => setOnlyMyRoles(!onlyMyRoles)}
                  >
                    <ListFilter aria-hidden="true" />{' '}
                    {onlyMyRoles ? 'My roles' : 'All roles'}
                  </Button>
                  <label className="text-xs text-muted-foreground">
                    Character{' '}
                    <select
                      value={characterFilter}
                      onChange={(event) =>
                        setCharacterFilter(event.target.value)
                      }
                      className="ml-2 rounded border border-border bg-secondary px-2 py-1 text-foreground"
                    >
                      <option value="">All</option>
                      {pack.characters
                        .filter((character) =>
                          project.enabledCharacterIds.includes(character.id),
                        )
                        .map((character) => (
                          <option key={character.id} value={character.id}>
                            {character.name}
                          </option>
                        ))}
                    </select>
                  </label>
                </div>
                <div className="grid max-h-[430px] auto-rows-min gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                  {visibleDialogues.map((dialogue) => (
                    <button
                      key={dialogue.id}
                      type="button"
                      disabled={recordingActive}
                      onClick={() => selectDialogue(dialogue.id)}
                      className={`flex h-11 min-w-0 items-center gap-3 rounded-sm border px-2 text-left transition-[color,border-color,opacity] ${selectedId === dialogue.id ? 'border-primary bg-primary/15 text-primary' : 'border-border bg-secondary hover:border-primary/50'} ${dialogueMatchesRoles(dialogue, project.enabledCharacterIds) ? '' : 'opacity-50 hover:opacity-75 focus-visible:opacity-100'}`}
                    >
                      <span className="text-[10px] font-black text-primary">
                        {String(
                          pack.dialogues.findIndex(
                            (item) => item.id === dialogue.id,
                          ) + 1,
                        ).padStart(2, '0')}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-xs font-semibold">
                        {dialogue.caption || dialogue.sourceRef}
                      </span>
                      {takes.some(
                        (take) =>
                          take.dialogueId === dialogue.id && take.selected,
                      ) && (
                        <span
                          className="text-[10px] font-bold text-primary"
                          aria-label="Recorded"
                        >
                          ✓
                        </span>
                      )}
                    </button>
                  ))}
                  {visibleDialogues.length === 0 && (
                    <p className="col-span-full text-center text-sm text-muted-foreground">
                      No dialogue matches the enabled roles.
                    </p>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>

        <aside className="workspace-sidebar lg:col-start-2 lg:row-start-1">
          {selected && (
            <RecordingStudio
              key={`${reloadVersion}:${selected.id}`}
              project={project}
              canEditTake={Boolean(canRecord)}
              dialogue={selected}
              takes={takes.filter((take) => take.dialogueId === selected.id)}
              {...recordingActions}
              onResolveTakeUrl={resolveTakeUrl}
              onResolveEffectTakeUrl={resolveEffectTakeUrl}
              onChanged={async () => {
                setLiveTake(null)
                await onTakesChanged?.()
              }}
              onRecordingActivityChange={setRecordingActive}
              onHearClip={hearClip}
              onStopClip={(reason) => {
                if (reason === 'recording-ended') finishClipPreview('take')
                else stopClip()
              }}
              clipPlaying={isPlaying}
              canHearClip={Boolean(
                audioUrl &&
                videoReady &&
                audioReady &&
                previewRange &&
                previewRange.endSeconds > previewRange.startSeconds,
              )}
              maxDurationSeconds={
                videoReady &&
                sampleDuration?.ref === selected.sourceRef &&
                Number.isFinite(sampleDuration.seconds) &&
                sampleDuration.seconds > 0
                  ? sampleDuration.seconds
                  : null
              }
              onRecordingStart={startRecordingPreview}
              onPreRollStart={startRecordingPreRoll}
              onRecordingStop={stopRecordingPreview}
              onRecordingSample={(elapsedSeconds, amplitude) => {
                setLiveLevel(amplitude)
                sampleRecording(elapsedSeconds, amplitude)
              }}
              onPlayRecording={playTakePreview}
              voiceEffect={voiceEffect}
              onChooseRoles={openRoles}
              onWatchDub={() => void openWatchDub()}
              dubReady={dubReady}
              clipPosition={selectedPackIndex + 1}
              clipCount={pack.dialogues.length}
              canPreviousClip={Boolean(previousAssigned)}
              canNextClip={Boolean(nextAssigned)}
              onPreviousClip={() => {
                if (previousAssigned) selectDialogue(previousAssigned.id)
              }}
              onNextClip={() => {
                if (nextAssigned) selectDialogue(nextAssigned.id)
              }}
              onRecordingProgress={(relativeSeconds) => {
                if (previewModeRef.current !== 'take') return
                takePlayheadRef.current = Math.min(
                  cue + relativeSeconds,
                  takeGuideEnd(Infinity),
                )
                setPlaybackSeconds(takePlayheadRef.current)
              }}
            />
          )}
          <div className="mt-5 space-y-2.5">
            {canRecord && (
              <VoiceEffectsPanel
                effect={voiceEffect}
                onChange={(effect) => void changeVoiceEffect(effect)}
              />
            )}
            {(
              [
                [
                  'Play original audio',
                  playOriginalDuringRecording,
                  setPlayOriginalDuringRecording,
                  'During recording',
                ],
                [
                  'Play clip video',
                  playClipVideo,
                  setPlayClipVideo,
                  'While hearing and recording',
                ],
                ['Fast mode', fastMode, setFastMode, 'Faster video export'],
              ] as const
            ).map(([label, checked, change, description]) => (
              <div
                key={label}
                className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3.5 py-3 text-xs"
              >
                <span>
                  <strong className="block">{label}</strong>
                  <span className="text-muted-foreground">{description}</span>
                </span>
                <Switch
                  checked={checked}
                  onCheckedChange={change}
                  label={label}
                />
              </div>
            ))}
          </div>
          <dialog
            ref={rolesDialogRef}
            tabIndex={-1}
            aria-label="Choose roles"
            className="roles-dialog border border-border bg-card p-6 text-foreground"
          >
            <div className="flex items-start justify-between gap-4 border-b border-border pb-5">
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-primary">
                  Cast
                </p>
                <h2 className="mt-1 text-2xl font-black uppercase">
                  Choose your roles
                </h2>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={closeRoles}
                aria-label="Close roles"
              >
                <X aria-hidden="true" />
              </Button>
            </div>
            <p className="mt-5 text-sm text-muted-foreground">
              Keep checked the roles you want to dub. Only their clips count
              toward recording progress and export.
            </p>
            <p className="mt-5 text-xs font-bold uppercase text-muted-foreground">
              Roles to dub
            </p>
            <div className="mt-3 max-h-[50vh] space-y-2 overflow-y-auto">
              {pack.characters.map((character) => (
                <label
                  key={character.id}
                  className={`flex cursor-pointer items-center justify-between rounded border px-4 py-3 text-sm ${project.enabledCharacterIds.includes(character.id) ? 'border-primary bg-primary/10' : 'border-border bg-secondary'}`}
                >
                  <span className="flex items-center gap-3">
                    <PackThumbnail
                      key={reloadVersion}
                      packId={pack.id}
                      loadAsset={resources.asset}
                      assetRef={
                        pack.dialogues.find(
                          (dialogue) =>
                            dialogue.characterIds.includes(character.id) &&
                            dialogue.imageRef,
                        )?.imageRef ?? pack.iconRef
                      }
                      className="size-12"
                    />
                    <span>
                      {character.name}
                      <span className="ml-2 text-xs text-muted-foreground">
                        {
                          pack.dialogues.filter((dialogue) =>
                            dialogue.characterIds.includes(character.id),
                          ).length
                        }{' '}
                        lines
                      </span>
                      {unavailableRoles.includes(character.id) && (
                        <span className="ml-2 text-xs text-muted-foreground">
                          Taken
                        </span>
                      )}
                      {character.inferred && (
                        <span className="ml-2 text-xs text-muted-foreground">
                          No tag in pack
                        </span>
                      )}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={project.enabledCharacterIds.includes(character.id)}
                    disabled={
                      rolesBusy ||
                      updatingRoles ||
                      unavailableRoles.includes(character.id)
                    }
                    onChange={() => void toggleRole(character.id)}
                    aria-label={`Dub ${character.name}`}
                    className="size-5 shrink-0 cursor-pointer accent-primary"
                  />
                </label>
              ))}
            </div>
            <Button className="mt-6 w-full" onClick={closeRoles}>
              Done
            </Button>
          </dialog>
        </aside>
      </div>
      <WatchDubDialog
        key={reloadVersion}
        project={watchProject}
        pack={pack}
        mode={roomProject ? 'room' : 'single'}
        contentVersion={watchContentVersion}
        completedLines={timeline.placements.length}
        totalLines={pack.dialogues.length}
        takes={takes}
        open={watchOpen}
        onClose={() => setWatchOpen(false)}
        fastMode={fastMode}
      />
    </MainElement>
  )
}
