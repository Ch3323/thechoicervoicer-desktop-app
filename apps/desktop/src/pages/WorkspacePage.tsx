import { useEffect, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useOutletContext, useParams } from 'react-router-dom'
import type {
  DubPack,
  DubbingProject,
  RecordingTake,
  VoiceEffect,
} from '@studio/shared'
import { BrandLockup } from '@/components/BrandLockup'
import { DubbingSession } from '@/components/DubbingSession'
import type { StudioSidebarContext } from '@/components/StudioSidebar'
import { Button } from '@/components/ui/button'
import { reportError } from '@/lib/error-toast'

export function WorkspacePage({
  embedded = false,
  activeProjectId,
}: {
  embedded?: boolean
  activeProjectId?: string
} = {}) {
  const { projectId } = useParams()
  const sidebar = useOutletContext<StudioSidebarContext | null>()

  return (
    <div
      className={`studio-app workspace-page bg-background text-foreground ${embedded ? 'workspace-embedded' : 'min-h-screen'}`}
    >
      <div
        className={
          embedded
            ? 'workspace-embedded-inner'
            : 'mx-auto max-w-[1500px] px-5 py-5 sm:px-8'
        }
      >
        {!embedded && (
          <header className="flex items-center justify-between border-b border-border pb-5">
            {sidebar && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => sidebar.openSidebar('recordings')}
              >
                <ArrowLeft aria-hidden="true" /> RECORDINGS
              </Button>
            )}
            <span className="workspace-brand">
              <BrandLockup compact />
              <span>/ NOW DUBBING</span>
            </span>
            <div className="flex items-center gap-3">
              <span className="text-xs text-muted-foreground">
                Changes saved automatically
              </span>
            </div>
          </header>
        )}
        <LocalSession
          key={activeProjectId ?? projectId}
          projectId={activeProjectId ?? projectId}
          embedded={embedded}
        />
      </div>
    </div>
  )
}

function LocalSession({
  projectId,
  embedded,
}: {
  projectId?: string
  embedded: boolean
}) {
  const [project, setProject] = useState<DubbingProject | null>(null)
  const [pack, setPack] = useState<DubPack | null>(null)
  const [takes, setTakes] = useState<RecordingTake[]>([])
  const [projectUnavailable, setProjectUnavailable] = useState(false)

  useEffect(() => {
    let active = true
    Promise.all([window.studio.listProjects(), window.studio.listPacks()]).then(
      ([projects, packs]) => {
        if (!active) return
        const foundProject = projects.find((item) => item.id === projectId)
        const foundPack = packs.find((item) => item.id === foundProject?.packId)
        if (!foundProject || !foundPack) {
          setProjectUnavailable(true)
          reportError('Project or Dub Pack could not be found.')
          return
        }
        setProject(foundProject)
        setPack(foundPack)
        window.studio.listTakes(foundProject.id).then(
          (items) => {
            if (active) setTakes(items)
          },
          (reason) => {
            if (active) reportError(reason)
          },
        )
      },
      (reason) => {
        if (!active) return
        setProjectUnavailable(true)
        reportError(reason)
      },
    )
    return () => {
      active = false
    }
  }, [projectId])

  if (!pack || !project)
    return (
      <p className="mt-12 text-center text-muted-foreground">
        {projectUnavailable ? 'Project unavailable' : 'Loading project…'}
      </p>
    )

  async function refreshTakes() {
    if (!projectId) return
    const [latestTakes, projects] = await Promise.all([
      window.studio.listTakes(projectId),
      window.studio.listProjects(),
    ])
    setTakes(latestTakes)
    const latest = projects.find((item) => item.id === projectId)
    if (latest)
      setProject((current) =>
        current && current.updatedAt < latest.updatedAt
          ? { ...current, updatedAt: latest.updatedAt }
          : current,
      )
  }

  async function toggleRole(roleId: string, enabled: boolean) {
    if (!project) return
    const roles = enabled
      ? [...project.enabledCharacterIds, roleId]
      : project.enabledCharacterIds.filter((id) => id !== roleId)
    const updated = await window.studio.updateProjectRoles(project.id, roles)
    setProject(updated)
  }

  async function saveVoiceEffect(dialogueId: string, effect: VoiceEffect) {
    if (!projectId) return
    const updated = await window.studio.updateVoiceEffect(
      projectId,
      dialogueId,
      effect,
    )
    setProject(updated)
  }

  return (
    <DubbingSession
      embedded={embedded}
      project={project}
      pack={pack}
      takes={takes}
      onToggleRole={toggleRole}
      onSaveVoiceEffect={saveVoiceEffect}
      onTakesChanged={refreshTakes}
    />
  )
}
