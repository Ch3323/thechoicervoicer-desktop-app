import { useState } from 'react'
import { Play } from 'lucide-react'
import type { OnlinePackDetails } from '@studio/shared'
import { OnlinePackLink } from '@/components/OnlinePackRichText'
import { PackPreview } from '@/components/PackPreview'

const thumbnailClass =
  'w-20 shrink-0 overflow-hidden rounded-md border border-border focus-visible:outline-2 focus-visible:outline-ring aria-pressed:border-primary'

export function OnlinePackGallery({
  title,
  images,
  videoIds = [],
}: {
  title: string
  images: OnlinePackDetails['images']
  videoIds?: string[]
}) {
  const [selected, setSelected] = useState(0)
  const currentImage = images[selected]
  const videoIndex = selected - images.length
  const videoId = videoIds[videoIndex]

  if (!currentImage && !videoId) return null

  return (
    <section aria-label="Pack previews">
      <div className="overflow-hidden rounded-xl border border-border">
        {currentImage ? (
          <PackPreview
            src={currentImage.url}
            alt={currentImage.caption || `Screenshot ${selected + 1} from ${title}`}
            fit="contain"
            eager
          />
        ) : (
          <iframe
            key={videoId}
            className="block aspect-video w-full bg-black"
            src={`https://www.youtube-nocookie.com/embed/${videoId}`}
            title={`${title} video ${videoIndex + 1}`}
            loading="lazy"
            sandbox="allow-scripts allow-same-origin allow-presentation"
            allowFullScreen
          />
        )}
      </div>
      {images.length + videoIds.length > 1 && (
        <div className="mt-2 flex gap-2 overflow-x-auto p-1">
          {images.map(({ url }, index) => (
            <button
              key={`${url}-${index}`}
              type="button"
              aria-label={`Show screenshot ${index + 1}`}
              aria-pressed={selected === index}
              onClick={() => setSelected(index)}
              className={thumbnailClass}
            >
              <PackPreview src={url} />
            </button>
          ))}
          {videoIds.map((id, index) => (
            <button
              key={id}
              type="button"
              aria-label={`Show video ${index + 1}`}
              aria-pressed={videoIndex === index}
              onClick={() => setSelected(images.length + index)}
              className={`relative ${thumbnailClass}`}
            >
              <PackPreview src={`https://i.ytimg.com/vi/${id}/mqdefault.jpg`} />
              <span className="pointer-events-none absolute inset-0 grid place-items-center">
                <Play
                  aria-hidden="true"
                  className="size-6 rounded-full bg-black/70 fill-current p-1.5 text-white"
                />
              </span>
            </button>
          ))}
        </div>
      )}
      {currentImage?.caption && (
        <p className="mt-2 text-sm text-muted-foreground">
          {currentImage.caption}
        </p>
      )}
      {videoId && (
        <div className="mt-2 text-sm">
          <OnlinePackLink
            url={new URL(`https://www.youtube.com/watch?v=${videoId}`)}
          >
            Watch on YouTube
          </OnlinePackLink>
        </div>
      )}
    </section>
  )
}
