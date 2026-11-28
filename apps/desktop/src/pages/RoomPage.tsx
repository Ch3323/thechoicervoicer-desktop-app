import { reportError } from '@/lib/error-toast'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  ChevronDown,
  Copy,
  Download,
  Film,
  Link2,
  RefreshCw,
  Users,
  X,
} from 'lucide-react'
import {
  canRecordDialogue,
  roomProjectForPlayer,
  type DubPack,
  type DubbingProject,
  type RoomState,
  type DiscoveredRoom,
  type RoomJoinInfo,
  type RoomPlayer,
  type ImportProgress,
  type VoiceEffect,
} from '@studio/shared'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { DubbingSession } from '@/components/DubbingSession'
import { PackThumbnail } from '@/components/PackThumbnail'
import { SessionTopBar } from '@/components/SessionTopBar'
type RoomInfo = { state: RoomState; playerId: string; address: string }
const roomResources = {
  preview: () => window.studio.roomGetPreviewUrl(),
  asset: (_packId: string, assetRef: string) => window.studio.roomGetAssetUrl(assetRef),
  waveform: (_projectId: string, dialogueId: string) => window.studio.roomGetWaveform(dialogueId),
}

const roomRecordingActions = {
  onSaveTake: (input: Parameters<Window['studio']['roomUploadTake']>[0]) => window.studio.roomUploadTake(input),
  onUpdateTakeGain: (takeId: string, gainDb: number) => window.studio.roomSetTakeGain(takeId, gainDb),
  onResolveTakeUrl: (takeId: string) => window.studio.roomGetTakeUrl(takeId),
  onResolveEffectTakeUrl: (dialogueId: string, takeId: string, effect: VoiceEffect, ...gain: [gainDb?: number]) =>
    window.studio.roomGetEffectTakeUrl(dialogueId, takeId, effect, ...gain),
}

export function RoomPage({
  embedded = false,
  modalOpen,
  onModalClose,
  onRoomInfoChange,
  onRoomExit,
}: {
  embedded?: boolean
  modalOpen?: boolean
  onModalClose?: () => void
  onRoomInfoChange?: (info: RoomInfo | null) => void
  onRoomExit?: (message: string) => void
} = {}) {
  const navigate = useNavigate()
  const MainElement = embedded ? 'div' : 'main'
  const setupDialogRef = useRef<HTMLDialogElement>(null)
  const lobbyDialogRef = useRef<HTMLDialogElement>(null)
  const joinRolesDialogRef = useRef<HTMLDialogElement>(null)
  const rolePickerRef = useRef<HTMLDialogElement>(null)
  const [internalModalOpen, setInternalModalOpen] = useState(true)
  const roomModalOpen = modalOpen ?? internalModalOpen
  const closeRoomModal = onModalClose ?? (() => setInternalModalOpen(false))
  const closeSetup = () => {
    if (embedded) closeRoomModal()
    else navigate('/')
  }
  const [info, setInfo] = useState<RoomInfo | null>(null)
  const [roomLoaded, setRoomLoaded] = useState(false)
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [code, setCode] = useState('')
  const [discoveredRooms, setDiscoveredRooms] = useState<DiscoveredRoom[]>([])
  const [discovering, setDiscovering] = useState(false)
  const [downloadProgress, setDownloadProgress] =
    useState<ImportProgress | null>(null)
  const [port, setPort] = useState(4318)
  const [mode, setMode] = useState<'create' | 'join'>('create')
  const [localPacks, setLocalPacks] = useState<DubPack[]>([])
  const [localProjects, setLocalProjects] = useState<DubbingProject[]>([])
  const [localRecordingCounts, setLocalRecordingCounts] = useState<
    Record<string, number>
  >({})
  const [selectedPackId, setSelectedPackId] = useState('')
  const [selectedProjectId, setSelectedProjectId] = useState('')
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>([])
  const [joinTarget, setJoinTarget] = useState<{
    address: string
    code: string
    details: RoomJoinInfo
  } | null>(null)
  const [selectedJoinRoleIds, setSelectedJoinRoleIds] = useState<string[]>([])
  const [selectedJoinPackId, setSelectedJoinPackId] = useState('')
  const [memberAction, setMemberAction] = useState<{
    action: 'promote' | 'kick'
    player: RoomPlayer
  } | null>(null)
  const onRoomExitRef = useRef(onRoomExit)
  useEffect(() => {
    onRoomExitRef.current = onRoomExit
  }, [onRoomExit])
  const [copied, setCopied] = useState<'code' | 'invite' | null>(null)
  const [busy, setBusy] = useState(false)
  const [showRolePicker, setShowRolePicker] = useState(false)
  const canShowRolePicker = showRolePicker && Boolean(info?.state.pack)
  const infoRef = useRef<RoomInfo | null>(null)
  const hasRoom = info !== null

  useEffect(() => {
    let active = true
    void window.studio.getRoom().then((room) => {
      if (!active) return
      if (room) {
        infoRef.current = room
        setInfo(room)
      }
      setRoomLoaded(true)
    }, (reason) => {
      if (!active) return
      setRoomLoaded(true)
      reportError(reason)
    })
    const unsubscribe = window.studio.onRoomState((state, reason) => {
      setRoomLoaded(true)
      const current = infoRef.current
      if (!state || !current) {
        infoRef.current = null
        setInfo(null)
        setShowRolePicker(false)
        setMemberAction(null)
        if (reason === 'kicked' || reason === 'expired') {
          const message =
            reason === 'kicked'
              ? 'The Host removed you from the room.'
              : 'Your room connection ended. Open Multiplayer to join again.'
          if (onRoomExitRef.current) onRoomExitRef.current(message)
          else reportError(message)
        }
        return
      }
      const next = { ...current, state }
      infoRef.current = next
      setInfo(next)
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (roomLoaded) onRoomInfoChange?.(info)
  }, [info, onRoomInfoChange, roomLoaded])

  useEffect(() => window.studio.onImportProgress?.(setDownloadProgress), [])

  const scanRooms = useCallback(async () => {
    setDiscovering(true)
    try {
      setDiscoveredRooms(await (window.studio.discoverRooms?.() ?? []))
    } catch (reason) {
      reportError(reason)
    } finally {
      setDiscovering(false)
    }
  }, [])

  useEffect(() => {
    if (info?.state.started) {
      closeRoomModal()
    }
    // Close the lobby once a game starts; reopening it remains user controlled.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info?.state.started])

  useEffect(() => {
    if (!roomModalOpen) return
    const dialog = hasRoom
      ? lobbyDialogRef.current
      : joinTarget
        ? joinRolesDialogRef.current
        : setupDialogRef.current
    if (!dialog) return
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else dialog.setAttribute('open', '')
    dialog.focus()
    return () => {
      if (typeof dialog.close === 'function' && dialog.open) dialog.close()
    }
  }, [hasRoom, joinTarget, roomModalOpen])

  useEffect(() => {
    if (!canShowRolePicker) return
    const dialog = rolePickerRef.current
    if (!dialog) return
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else dialog.setAttribute('open', '')
    dialog.focus()
    return () => {
      if (typeof dialog.close === 'function' && dialog.open) dialog.close()
    }
  }, [canShowRolePicker])

  const state = info?.state
  const isHost = Boolean(state && info?.playerId === state.hostPlayerId)
  const myPlayer = state?.players.find((player) => player.id === info?.playerId)
  const localPackReady = Boolean(
    isHost || (myPlayer && myPlayer.packReady !== false),
  )
  const ready = Boolean(info && state?.readyPlayerIds.includes(info.playerId))
  const connectedPlayers =
    state?.players.filter((player) => player.connected) ?? []
  const firstRoleByPlayer = new Map<string, string>()
  for (const character of state?.pack?.characters ?? []) {
    const ownerId = state?.assignments[character.id]
    if (ownerId && !firstRoleByPlayer.has(ownerId))
      firstRoleByPlayer.set(ownerId, character.id)
  }
  const allReady =
    connectedPlayers.length > 0 &&
    connectedPlayers.every(
      (player) =>
        player.packReady !== false && state?.readyPlayerIds.includes(player.id),
    )
  const project =
    state && info ? roomProjectForPlayer(state, info.playerId) : null
  const recordedDialogueIds = new Set(
    state?.takes.filter((take) => take.selected).map((take) => take.dialogueId),
  )

  useEffect(() => {
    void window.studio.listPacks().then(
      (packs) => {
        setLocalPacks(packs)
        setSelectedPackId((current) => current || packs[0]?.id || '')
      },
      (reason) => reportError(reason),
    )
    if (window.studio.listProjects) {
      void (async () => {
        try {
          const projects = await window.studio.listProjects()
          const counts = await Promise.all(
            projects.map(
              async (project) =>
                [
                  project.id,
                  (await window.studio.listTakes?.(project.id))?.filter(
                    (take) => take.selected,
                  ).length ?? 0,
                ] as const,
            ),
          )
          setLocalProjects(projects)
          setLocalRecordingCounts(Object.fromEntries(counts))
        } catch (reason) {
          reportError(reason)
        }
      })()
    }
  }, [])

  const setupPack = localPacks.find((item) => item.id === selectedPackId)
  const setupProjects = localProjects
    .filter(
      (item) =>
        item.packId === selectedPackId && localRecordingCounts[item.id] > 0,
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const selectedJoinPack = localPacks.find(
    (item) => item.id === selectedJoinPackId,
  )

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    try {
      await action()
    } catch (reason) {
      reportError(reason)
    } finally {
      setBusy(false)
    }
  }

  async function host() {
    await run(async () => {
      if (!setupPack || selectedRoleIds.length === 0)
        throw new Error('Choose a pack and at least one role')
      const room = await window.studio.createRoom(name, port)
      try {
        await window.studio.roomSetPack(
          setupPack.id,
          selectedProjectId || undefined,
        )
        for (const roleId of selectedRoleIds)
          await window.studio.roomClaimRole(roleId)
        const updated = await window.studio.getRoom()
        infoRef.current = updated ?? room
        setInfo(updated ?? room)
      } catch (reason) {
        await window.studio.roomClose()
        throw reason
      }
    })
  }
  async function join(selectedAddress?: string, selectedCode?: string) {
    await run(async () => {
      const playerName = name.trim()
      if (!playerName) throw new Error('Enter your name to join a room')
      let targetAddress = selectedAddress ?? address.trim()
      const targetCode = selectedCode ?? code.trim()
      if (!targetAddress && targetCode) {
        const rooms = await window.studio.discoverRooms()
        setDiscoveredRooms(rooms)
        const found = rooms.find(
          (room) => room.code === targetCode.toUpperCase(),
        )
        if (!found)
          throw new Error(
            'Room code not found on the local network. Enter the Host IP address instead.',
          )
        targetAddress = found.address
      }
      if (!targetAddress)
        throw new Error('Enter a room code or Host IP address')
      const details = await window.studio.getRoomJoinInfo(
        targetAddress,
        targetCode,
        playerName,
      )
      setLocalPacks(await window.studio.listPacks())
      setSelectedJoinRoleIds([])
      setSelectedJoinPackId(
        details.rejoining ? (details.matchingPacks[0]?.id ?? '') : '',
      )
      setJoinTarget({ address: targetAddress, code: targetCode, details })
    })
  }
  async function confirmJoin() {
    if (!joinTarget) return
    await run(async () => {
      if (
        !selectedJoinPackId ||
        !joinTarget.details.matchingPacks.some(
          (pack) => pack.id === selectedJoinPackId,
        )
      )
        throw new Error('Download or select the matching Dub Pack first')
      const { started, rejoining } = joinTarget.details
      if (!started && !rejoining && !selectedJoinRoleIds.length)
        throw new Error('Choose at least one available role')
      let room: RoomInfo
      try {
        room = await window.studio.joinRoom(
          joinTarget.address,
          joinTarget.details.code,
          name.trim(),
          selectedJoinPackId,
          rejoining ? undefined : selectedJoinRoleIds,
          ...(rejoining ? [true] : []),
        )
      } catch (reason) {
        try {
          const details = await window.studio.getRoomJoinInfo(
            joinTarget.address,
            joinTarget.code,
            name.trim(),
          )
          setJoinTarget({ ...joinTarget, details })
          setSelectedJoinPackId((current) =>
            details.matchingPacks.some((pack) => pack.id === current)
              ? current
              : '',
          )
          setSelectedJoinRoleIds((current) =>
            current.filter((id) =>
              details.roles.some((role) => role.id === id && role.available),
            ),
          )
        } catch {
          // Preserve the join error when the Host is no longer reachable.
        }
        throw reason
      }
      setJoinTarget(null)
      infoRef.current = room
      setInfo(room)
    })
  }
  async function importPack() {
    await run(async () => {
      const pack = await window.studio.importPack()
      if (!pack) return
      setLocalPacks(await window.studio.listPacks())
      setSelectedPackId(pack.id)
      setSelectedRoleIds([])
    })
  }
  async function downloadJoinPack() {
    if (!joinTarget) return
    await run(async () => {
      setDownloadProgress(null)
      const pack = await window.studio.prepareRoomPack(
        joinTarget.address,
        joinTarget.details.code,
      )
      const details = await window.studio.getRoomJoinInfo(
        joinTarget.address,
        joinTarget.details.code,
        name.trim(),
      )
      setJoinTarget({ ...joinTarget, details })
      setLocalPacks(await window.studio.listPacks())
      if (!details.matchingPacks.some((item) => item.id === pack.id))
        throw new Error(
          'The Host pack changed. Download the current pack again.',
        )
      setSelectedJoinPackId(pack.id)
    })
  }

  async function copyRoom(kind: 'code' | 'invite') {
    if (!info) return
    try {
      await window.studio.copyRoomDetails(kind)
      setCopied(kind)
    } catch {
      reportError(
        'Could not copy room details. Share the code and host address shown here.',
      )
    }
  }
  async function leave() {
    await run(async () => {
      setShowRolePicker(false)
      if (isHost) await window.studio.roomClose()
      else {
        const result = await window.studio.roomLeave()
        if (result?.historySaved === false)
          reportError('Some room recordings could not be saved to this device.')
      }
      infoRef.current = null
      setInfo(null)
    })
  }
  function renderMemberActions(player: RoomPlayer) {
    if (!isHost || player.id === info?.playerId) return null
    const popoverId = `room-actions-${player.id}`
    return (
      <>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="shrink-0"
          aria-label={`Actions for ${player.displayName}`}
          popoverTarget={popoverId}
          disabled={busy}
        >
          Actions <ChevronDown aria-hidden="true" />
        </Button>
        <div
          popover="auto"
          id={popoverId}
          className="multiplayer-member-actions rounded-lg border border-border bg-card p-1 text-foreground shadow-lg"
        >
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="w-full justify-start"
            aria-label={`Promote ${player.displayName} to Host`}
            disabled={busy || !player.connected || player.packReady === false}
            onClick={(event) => {
              event.currentTarget.parentElement?.hidePopover?.()
              setMemberAction({ action: 'promote', player })
            }}
          >
            Promote to Host
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="w-full justify-start text-red-300"
            aria-label={`Kick ${player.displayName}`}
            disabled={busy}
            onClick={(event) => {
              event.currentTarget.parentElement?.hidePopover?.()
              setMemberAction({ action: 'kick', player })
            }}
          >
            Kick
          </Button>
        </div>
      </>
    )
  }
  return (
    <MainElement
      className={`studio-app workspace-page bg-background text-foreground ${embedded ? 'room-embedded workspace-embedded' : 'min-h-screen'}`}
    >
      {!embedded && (
        <SessionTopBar
          title={state?.pack?.metadata.title}
          roomCode={state?.code}
          onOpenRoom={() => setInternalModalOpen(true)}
          onLeaveRoom={info ? () => void leave() : undefined}
        />
      )}
      <div
        className={
          embedded
            ? 'space-y-6'
            : 'mx-auto max-w-[1500px] space-y-6 px-5 py-6 sm:px-8'
        }
      >
        {myPlayer?.connected === false && (
          <p role="status" className="text-sm text-muted-foreground">
            Reconnecting to the room…
          </p>
        )}
        {!info && joinTarget && roomModalOpen ? (
          <dialog
            ref={joinRolesDialogRef}
            tabIndex={-1}
            className="multiplayer-panel multiplayer-setup-dialog multiplayer-join-roles-dialog"
            aria-label="Choose available roles"
            onCancel={(event) => {
              event.preventDefault()
              setJoinTarget(null)
            }}
          >
            <div className="multiplayer-heading">
              <h1>
                {joinTarget.details.rejoining
                  ? 'REJOIN ROOM'
                  : selectedJoinPackId
                    ? 'CHOOSE YOUR ROLES'
                    : 'CHOOSE YOUR PACK'}
              </h1>
              <button
                type="button"
                aria-label="Back to rooms"
                onClick={() => setJoinTarget(null)}
              >
                <X aria-hidden="true" />
              </button>
            </div>
            <div className="multiplayer-form">
              <div className="multiplayer-pack-line multiplayer-lobby-pack">
                <div className="multiplayer-lobby-pack-details">
                  <small>VOICE PACK</small>
                  <strong>{joinTarget.details.title}</strong>
                  <span>{joinTarget.details.roles.length} roles</span>
                </div>
                <Button
                  size="icon"
                  className="multiplayer-pack-download-button"
                  aria-label="Download pack from Host"
                  title="Download pack from Host"
                  disabled={busy}
                  onClick={() => void downloadJoinPack()}
                >
                  <Download aria-hidden="true" />
                </Button>
              </div>
              <label className="multiplayer-field">
                MATCHING PACK ON THIS DEVICE
                <span className="multiplayer-select-control">
                  <select
                    aria-label="Matching Dub Pack"
                    value={selectedJoinPackId}
                    disabled={
                      busy || joinTarget.details.matchingPacks.length === 0
                    }
                    onChange={(event) => {
                      setSelectedJoinPackId(event.target.value)
                      setSelectedJoinRoleIds([])
                    }}
                  >
                    <option value="">SELECT A PACK</option>
                    {joinTarget.details.matchingPacks.map((pack) => (
                      <option key={pack.id} value={pack.id}>
                        {pack.title}
                      </option>
                    ))}
                  </select>
                  <ChevronDown aria-hidden="true" />
                </span>
              </label>
              {!selectedJoinPackId && (
                <p className="multiplayer-hint">
                  Download the Host pack or select a matching pack on this
                  device to choose roles.
                </p>
              )}
              {busy && downloadProgress && (
                <p className="multiplayer-hint" role="status">
                  {downloadProgress.phase === 'saving'
                    ? 'Verifying and saving pack…'
                    : downloadProgress.totalBytes > 0
                      ? `${Math.round((downloadProgress.completedBytes / downloadProgress.totalBytes) * 100)}% downloaded`
                      : 'Preparing pack download…'}
                </p>
              )}
              {selectedJoinPackId && !joinTarget.details.rejoining && (
                <>
                  <div className="multiplayer-role-title">
                    YOUR ROLES · SELECT ONE OR MORE
                  </div>
                  <div className="multiplayer-role-grid">
                    {joinTarget.details.roles.map((role) => {
                      const checked = selectedJoinRoleIds.includes(role.id)
                      return (
                        <label
                          key={role.id}
                          className={`multiplayer-role-option ${checked ? 'selected' : ''} ${!role.available ? 'unavailable' : ''}`}
                        >
                          {selectedJoinPack && (
                            <PackThumbnail
                              packId={selectedJoinPack.id}
                              assetRef={roleImageRef(selectedJoinPack, role.id)}
                              className="multiplayer-role-avatar"
                            />
                          )}
                          <span>
                            <strong>{role.name}</strong>
                            <small>{role.clips} CLIPS</small>
                          </span>
                          <input
                            type="checkbox"
                            disabled={!role.available || busy}
                            checked={checked}
                            onChange={() =>
                              setSelectedJoinRoleIds((current) =>
                                checked
                                  ? current.filter((id) => id !== role.id)
                                  : [...current, role.id],
                              )
                            }
                          />
                        </label>
                      )
                    })}
                  </div>
                </>
              )}
              {selectedJoinPackId &&
                joinTarget.details.started &&
                !joinTarget.details.rejoining && (
                  <p className="multiplayer-hint">
                    This session is in progress. You can join now and choose
                    available roles later.
                  </p>
                )}
              {selectedJoinPackId && (
                <Button
                  className="multiplayer-primary"
                  disabled={
                    busy ||
                    (!joinTarget.details.started &&
                      !joinTarget.details.rejoining &&
                      !selectedJoinRoleIds.length)
                  }
                  onClick={() => void confirmJoin()}
                >
                  {busy
                    ? 'JOINING…'
                    : joinTarget.details.rejoining ? 'REJOIN ROOM' : 'JOIN ROOM'}
                </Button>
              )}
            </div>
          </dialog>
        ) : !info && roomModalOpen ? (
          <dialog
            ref={setupDialogRef}
            tabIndex={-1}
            className="multiplayer-panel multiplayer-setup-dialog"
            aria-label="Multiplayer mode"
            onCancel={(event) => {
              event.preventDefault()
              closeSetup()
            }}
          >
            <div className="multiplayer-heading">
              <h1>MULTIPLAYER MODE</h1>
              <button
                type="button"
                onClick={closeSetup}
                aria-label="Close multiplayer"
              >
                <X aria-hidden="true" />
              </button>
            </div>
            <div
              className="multiplayer-tabs"
              role="tablist"
              aria-label="Room action"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'create'}
                onClick={() => setMode('create')}
              >
                CREATE ROOM
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'join'}
                onClick={() => {
                  setMode('join')
                  void scanRooms()
                }}
              >
                JOIN ROOM
              </button>
            </div>
            <div className="multiplayer-form">
              <label className="multiplayer-field">
                YOUR NAME
                <input
                  value={name}
                  maxLength={32}
                  autoFocus
                  required
                  placeholder="Enter your name"
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              {mode === 'join' && (
                <>
                  <div className="multiplayer-room-browser">
                    <div className="multiplayer-room-browser-heading">
                      <span>AVAILABLE ROOMS</span>
                      <Button
                        variant="outline"
                        className="multiplayer-refresh"
                        aria-label={
                          discovering ? 'Scanning rooms' : 'Refresh rooms'
                        }
                        title={discovering ? 'Scanning rooms' : 'Refresh rooms'}
                        onClick={() => void scanRooms()}
                        disabled={discovering}
                      >
                        <RefreshCw
                          aria-hidden="true"
                          className={
                            discovering ? 'multiplayer-refresh-spinning' : ''
                          }
                        />
                      </Button>
                    </div>
                    <div className="multiplayer-room-list">
                      {discoveredRooms.map((room) => (
                        <button
                          key={room.address}
                          type="button"
                          className="multiplayer-room-card"
                          disabled={busy || !name.trim()}
                          onClick={() => void join(room.address, room.code)}
                        >
                          <span className="multiplayer-room-card-icon">
                            <Users aria-hidden="true" />
                          </span>
                          <span className="multiplayer-room-card-details">
                            <strong>{room.title}</strong>
                            <small>
                              {room.players}{' '}
                              {room.players === 1 ? 'player' : 'players'} ·{' '}
                              {room.address}
                            </small>
                          </span>
                          <span className="multiplayer-room-card-action">
                            JOIN <ArrowRight aria-hidden="true" />
                          </span>
                        </button>
                      ))}
                      {!discovering && discoveredRooms.length === 0 && (
                        <small className="multiplayer-room-empty">
                          No rooms found. You can enter an address below.
                        </small>
                      )}
                    </div>
                  </div>
                  <p className="multiplayer-role-title multiplayer-join-by-title">
                    JOIN BY CODE OR IP ADDRESS
                  </p>
                  <label className="multiplayer-field">
                    ROOM CODE (OPTIONAL)
                    <input
                      className="room-code-input"
                      value={code}
                      maxLength={6}
                      placeholder="ABC234"
                      onChange={(event) =>
                        setCode(event.target.value.toUpperCase())
                      }
                    />
                  </label>
                  <label className="multiplayer-field">
                    HOST IP ADDRESS (OPTIONAL)
                    <input
                      value={address}
                      placeholder="192.168.1.5 or 192.168.1.5:4318"
                      onChange={(event) => setAddress(event.target.value)}
                    />
                  </label>
                </>
              )}
              {mode === 'create' && (
                <>
                  <div className="multiplayer-pack-line">
                    {setupPack && (
                      <div className="multiplayer-pack-art">
                        <PackThumbnail
                          packId={setupPack.id}
                          assetRef={setupPack.iconRef}
                        />
                      </div>
                    )}
                    <div className="multiplayer-field">
                      <label htmlFor="multiplayer-voice-pack">VOICE PACK</label>
                      <div className="multiplayer-pack-controls">
                        <span className="multiplayer-select-control">
                          <select
                            id="multiplayer-voice-pack"
                            aria-label="Voice pack"
                            value={selectedPackId}
                            disabled={localPacks.length === 0}
                            onChange={(event) => {
                              setSelectedPackId(event.target.value)
                              setSelectedProjectId('')
                              setSelectedRoleIds([])
                            }}
                          >
                            {localPacks.length === 0 && (
                              <option value="">No Dub Packs imported</option>
                            )}
                            {localPacks.map((pack) => (
                              <option key={pack.id} value={pack.id}>
                                {pack.metadata.title}
                              </option>
                            ))}
                          </select>
                          <ChevronDown aria-hidden="true" />
                        </span>
                        <Button
                          variant="outline"
                          onClick={() => void importPack()}
                          disabled={busy}
                        >
                          IMPORT ZIP
                        </Button>
                      </div>
                      {setupPack && (
                        <small>
                          {setupPack.dialogues.length} clips ·{' '}
                          {setupPack.characters.length} roles
                        </small>
                      )}
                    </div>
                  </div>
                  <label className="multiplayer-field">
                    RECORDING (OPTIONAL)
                    <span className="multiplayer-select-control">
                      <select
                        aria-label="Recording to continue"
                        value={selectedProjectId}
                        onChange={(event) =>
                          setSelectedProjectId(event.target.value)
                        }
                      >
                        <option value="">Start a new recording</option>
                        {setupProjects.map((project) => (
                          <option key={project.id} value={project.id}>
                            {new Date(project.updatedAt).toLocaleString()} ·{' '}
                            {project.session === 'multiplayer'
                              ? 'Multiplayer'
                              : 'Singleplayer'}{' '}
                            · {localRecordingCounts[project.id]} clips ·{' '}
                            {project.id.slice(0, 8)}
                          </option>
                        ))}
                      </select>
                      <ChevronDown aria-hidden="true" />
                    </span>
                  </label>
                  <div className="multiplayer-role-title">
                    YOUR ROLES · SELECT ONE OR MORE
                  </div>
                  <div className="multiplayer-role-grid">
                    {setupPack?.characters.map((character) => {
                      const checked = selectedRoleIds.includes(character.id)
                      const clips = setupPack.dialogues.filter((dialogue) =>
                        dialogue.characterIds.includes(character.id),
                      ).length
                      return (
                        <label
                          key={character.id}
                          className={`multiplayer-role-option ${checked ? 'selected' : ''}`}
                        >
                          <PackThumbnail
                            packId={setupPack.id}
                            assetRef={roleImageRef(setupPack, character.id)}
                            className="multiplayer-role-avatar"
                          />
                          <span>
                            <strong>{character.name}</strong>
                            <small>{clips} CLIPS</small>
                          </span>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedRoleIds((current) =>
                                checked
                                  ? current.filter((id) => id !== character.id)
                                  : [...current, character.id],
                              )
                            }
                          />
                        </label>
                      )
                    })}
                    {!setupPack && (
                      <p className="multiplayer-hint">
                        Choose or import a pack to see its roles.
                      </p>
                    )}
                  </div>
                  <label className="multiplayer-field">
                    NETWORK PORT
                    <input
                      type="number"
                      min={1024}
                      max={65535}
                      value={port}
                      onChange={(event) => setPort(Number(event.target.value))}
                    />
                  </label>
                </>
              )}
              <Button
                className="multiplayer-primary"
                onClick={() => void (mode === 'create' ? host() : join())}
                disabled={
                  busy ||
                  (mode === 'create'
                    ? !name.trim() || !setupPack || selectedRoleIds.length === 0
                    : !name.trim() ||
                      (!address.trim() && code.trim().length !== 6))
                }
              >
                {busy
                  ? 'CONNECTING…'
                  : mode === 'create'
                    ? 'CREATE ROOM'
                    : 'JOIN ROOM'}
              </Button>
              <p className="multiplayer-foot">
                Each player keeps their own Dub Pack copy.
              </p>
            </div>
          </dialog>
        ) : !info ? (
          <p className="multiplayer-hint mt-8 text-center">
            Open Multiplayer to create or join a room.
          </p>
        ) : state && roomModalOpen ? (
          <dialog
            ref={lobbyDialogRef}
            tabIndex={-1}
            className="multiplayer-panel multiplayer-lobby multiplayer-setup-dialog"
            aria-label="Room lobby"
            onCancel={(event) => {
              event.preventDefault()
              setShowRolePicker(false)
              closeRoomModal()
            }}
          >
            <div className="multiplayer-heading">
              <h1>MULTIPLAYER MODE</h1>
              <button
                type="button"
                aria-label="Close room details"
                onClick={() => {
                  setShowRolePicker(false)
                  closeRoomModal()
                }}
              >
                <X aria-hidden="true" />
              </button>
            </div>
            <p className="multiplayer-lobby-message">
              Share the room details.{' '}
              {state.pack?.characters.filter(
                (character) => !state.assignments[character.id],
              ).length ?? 0}{' '}
              more roles need a player.
            </p>
            {state.takes.some((take) => take.selected) && (
              <p className="multiplayer-lobby-message">
                Continuing {state.takes.filter((take) => take.selected).length}{' '}
                recorded clips.
              </p>
            )}
            <div className="multiplayer-room-code">
              <small>ROOM CODE</small>
              <strong>{state.code}</strong>
            </div>
            <div className="multiplayer-copy-row">
              <button type="button" onClick={() => void copyRoom('code')}>
                <Copy aria-hidden="true" />{' '}
                {copied === 'code' ? 'COPIED' : 'COPY CODE'}
              </button>
              <button type="button" onClick={() => void copyRoom('invite')}>
                <Link2 aria-hidden="true" />{' '}
                {copied === 'invite' ? 'COPIED' : 'COPY INVITE DETAILS'}
              </button>
            </div>
            <p className="multiplayer-address">
              Host address: <strong>{info.address}</strong>
            </p>
            {state.pack ? (
              <>
                <div className="multiplayer-pack-line multiplayer-lobby-pack">
                  <div className="multiplayer-pack-art">
                    <RoomPackThumbnail
                      assetRef={state.pack.iconRef}
                    />
                  </div>
                  <div className="multiplayer-lobby-pack-details">
                    <small>VOICE PACK</small>
                    <strong>{state.pack.metadata.title}</strong>
                    <span>
                      {state.pack.dialogues.length} clips ·{' '}
                      {state.pack.characters.length} roles
                    </span>
                  </div>
                  {localPackReady && (
                    <Button
                      className="multiplayer-choose-roles"
                      variant="outline"
                      onClick={() => setShowRolePicker(true)}
                    >
                      CHOOSE ROLES
                    </Button>
                  )}
                </div>
                <div className="multiplayer-lobby-roles">
                  {state.pack.characters.map((character, index) => {
                    const ownerId = state.assignments[character.id]
                    const owner = state.players.find(
                      (player) => player.id === ownerId,
                    )
                    const mine = ownerId === info.playerId
                    const roleDialogues = state.pack!.dialogues.filter(
                      (dialogue) =>
                        dialogue.characterIds.includes(character.id),
                    )
                    const clips = roleDialogues.length
                    const recorded = roleDialogues.filter((dialogue) =>
                      recordedDialogueIds.has(dialogue.id),
                    ).length
                    return (
                      <div
                        className={`multiplayer-lobby-role ${mine ? 'mine' : ''}`}
                        key={character.id}
                      >
                        <span
                          className="multiplayer-role-avatar"
                          style={{
                            borderColor: `hsl(${(index * 43) % 360} 80% 60%)`,
                          }}
                        >
                          <RoomPackThumbnail
                            assetRef={roleImageRef(state.pack!, character.id)}
                          />
                        </span>
                        <span className="multiplayer-lobby-role-copy">
                          <strong>
                            {character.name} {owner?.isHost ? '⚑' : ''}
                          </strong>
                          <small>{clips} CLIPS</small>
                          {owner && (
                            <em>
                              {owner.displayName}
                              {!owner.connected && ' (Disconnected)'}
                            </em>
                          )}
                        </span>
                        {owner &&
                          firstRoleByPlayer.get(owner.id) === character.id &&
                          renderMemberActions(owner)}
                        <span
                          className={`multiplayer-role-progress ${recorded === clips ? 'complete' : ''}`}
                          aria-label={`${character.name}: ${recorded} of ${clips} lines recorded`}
                        >
                          {recorded}/{clips}
                        </span>
                      </div>
                    )
                  })}
                  {state.players
                    .filter((player) => !firstRoleByPlayer.has(player.id))
                    .map((player) => (
                      <div className="multiplayer-lobby-role" key={player.id}>
                        <span className="multiplayer-lobby-role-copy">
                          <strong>
                            {player.displayName} {player.isHost ? '⚑' : ''}
                          </strong>
                          <small>
                            {player.connected ? 'No assigned roles' : 'Disconnected'}
                          </small>
                        </span>
                        {renderMemberActions(player)}
                      </div>
                    ))}
                </div>
              </>
            ) : (
              <p className="multiplayer-hint">
                Waiting for the host to choose a voice pack.
              </p>
            )}
            {!state.started && (
              <Button
                className={`multiplayer-primary ${ready ? 'multiplayer-cancel-ready' : ''}`}
                disabled={
                  busy ||
                  !state.pack ||
                  !localPackReady ||
                  (!isHost && !project?.enabledCharacterIds.length)
                }
                onClick={() =>
                  void run(() => window.studio.roomSetReady(!ready))
                }
              >
                {ready
                  ? 'CANCEL READY'
                  : localPackReady
                    ? 'READY TO PLAY'
                    : 'DOWNLOAD PACK FIRST'}
              </Button>
            )}
            {isHost && !state.started && (
              <Button
                className="multiplayer-start"
                disabled={busy || !allReady || !state.pack}
                onClick={() => void run(() => window.studio.roomStart())}
              >
                START GAME
              </Button>
            )}
            <Button
              className="multiplayer-lobby-leave"
              variant="outline"
              disabled={busy}
              onClick={() => void leave()}
            >
              LEAVE ROOM
            </Button>
          </dialog>
        ) : !state?.started && !embedded ? (
          <p className="multiplayer-hint mt-8 text-center">
            Waiting to start. Open In room to see players and roles.
          </p>
        ) : null}
        {info && state?.started && state.pack && state.project && project && (
          <DubbingSession
            key={state.project.id}
            embedded
            pack={state.pack}
            project={project}
            takes={state.takes}
            roomProject={state.project}
            resources={roomResources}
            mediaAvailable={localPackReady}
            recordingActions={roomRecordingActions}
            canRecordDialogue={(dialogueId) => canRecordDialogue(state, info.playerId, dialogueId)}
            unavailableRoles={Object.entries(state.assignments)
              .filter(([, owner]) => owner !== info.playerId)
              .map(([roleId]) => roleId)}
            rolesBusy={busy}
            onToggleRole={(roleId, enabled) =>
              run(() => enabled ? window.studio.roomClaimRole(roleId) : window.studio.roomReleaseRole(roleId))
            }
            onSaveVoiceEffect={(dialogueId, effect) => window.studio.roomSetVoiceEffect(dialogueId, effect)}
          />
        )}
      </div>
      {memberAction && isHost && roomModalOpen && (
        <ConfirmDialog
          title={
            memberAction.action === 'promote'
              ? 'Transfer Host controls?'
              : 'Kick room member?'
          }
          description={
            memberAction.action === 'promote'
              ? `${memberAction.player.displayName} will become the Host. Keep this app open on the computer that created the room.`
              : `${memberAction.player.displayName} will leave the room and their roles will become available. Their saved takes will stay in the project.`
          }
          confirmLabel={memberAction.action === 'promote' ? 'Promote' : 'Kick'}
          onCancel={() => setMemberAction(null)}
          onConfirm={() => {
            setMemberAction(null)
            void run(() =>
              memberAction.action === 'promote'
                ? window.studio.roomPromoteMember(memberAction.player.id)
                : window.studio.roomKickMember(memberAction.player.id),
            )
          }}
        />
      )}
      {canShowRolePicker && info && state?.pack && (
        <dialog
          ref={rolePickerRef}
          tabIndex={-1}
          className="multiplayer-panel multiplayer-setup-dialog"
          aria-label="Choose roles"
          onCancel={(event) => {
            event.preventDefault()
            setShowRolePicker(false)
          }}
        >
          <div className="multiplayer-heading">
            <h1>CHOOSE YOUR ROLES</h1>
            <button
              type="button"
              aria-label="Close role picker"
              onClick={() => setShowRolePicker(false)}
            >
              <X aria-hidden="true" />
            </button>
          </div>
          <div className="multiplayer-form">
            <div className="multiplayer-role-title">
              YOUR ROLES · SELECT ONE OR MORE
            </div>
            <div className="multiplayer-role-grid">
              {state.pack.characters.map((character) => {
                const ownerId = state.assignments[character.id]
                const mine = ownerId === info.playerId
                const unavailable = Boolean(ownerId && !mine)
                const clips = state.pack!.dialogues.filter((dialogue) =>
                  dialogue.characterIds.includes(character.id),
                ).length
                return (
                  <label
                    key={character.id}
                    className={`multiplayer-role-option ${mine ? 'selected' : ''} ${unavailable ? 'unavailable' : ''}`}
                  >
                    <span className="multiplayer-role-avatar">
                      <RoomPackThumbnail
                        assetRef={roleImageRef(state.pack!, character.id)}
                      />
                    </span>
                    <span>
                      <strong>{character.name}</strong>
                      <small>{unavailable ? 'TAKEN' : `${clips} CLIPS`}</small>
                    </span>
                    <input
                      type="checkbox"
                      checked={mine}
                      disabled={busy || unavailable}
                      onChange={() =>
                        void run(() =>
                          mine
                            ? window.studio.roomReleaseRole(character.id)
                            : window.studio.roomClaimRole(character.id),
                        )
                      }
                    />
                  </label>
                )
              })}
            </div>
          </div>
        </dialog>
      )}
    </MainElement>
  )
}

function roleImageRef(pack: DubPack, characterId: string): string | undefined {
  return (
    pack.dialogues.find(
      (dialogue) =>
        dialogue.characterIds.includes(characterId) && dialogue.imageRef,
    )?.imageRef ??
    pack.iconRef ??
    pack.dialogues.find((dialogue) => dialogue.imageRef)?.imageRef
  )
}

function RoomPackThumbnail({
  assetRef,
}: {
  assetRef?: string
}) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!assetRef) return
    let active = true
    void window.studio.roomGetAssetUrl(assetRef).then(
      (value) => {
        if (active) setUrl(value)
      },
      () => {
        if (active) setUrl('')
      },
    )
    return () => {
      active = false
    }
  }, [assetRef])
  return url ? <img src={url} alt="" /> : <Film aria-hidden="true" />
}
