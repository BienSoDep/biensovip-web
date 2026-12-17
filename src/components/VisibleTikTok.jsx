import { useEffect, useRef, useState } from 'react';
import TikTokEmbed, { extractVideoId } from './TikTokEmbed.jsx';

const playerOrigin = 'https://www.tiktok.com';

function VisiblePlayer({ id, videoUrl, title, thumbnailUrl, compact }) {
  const card = useRef(null);
  const frame = useRef(null);
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let inView = false;
    let ready = false;

    function syncPlayback() {
      if (!ready) return;
      frame.current?.contentWindow?.postMessage({
        'x-tiktok-player': true,
        type: inView && !document.hidden ? 'play' : 'pause',
      }, playerOrigin);
    }

    function receiveMessage(event) {
      if (event.origin !== playerOrigin || event.source !== frame.current?.contentWindow) return;

      if (event.data?.type === 'onPlayerReady') {
        ready = true;
        syncPlayback();
      } else if (event.data?.type === 'onStateChange' && event.data.value === 1 && (!inView || document.hidden)) {
        ready = true;
        syncPlayback();
      } else if (event.data?.type === 'onPlayerError') {
        setFailed(true);
      }
    }

    const observer = new IntersectionObserver(([entry]) => {
      // A zero-area edge intersection should not start a player.
      inView = entry.isIntersecting && entry.intersectionRatio >= 0.01;
      if (inView && !document.hidden) setStarted(true);
      syncPlayback();
    }, { threshold: 0.01 });

    function onVisibilityChange() {
      if (inView && !document.hidden) setStarted(true);
      syncPlayback();
    }

    window.addEventListener('message', receiveMessage);
    document.addEventListener('visibilitychange', onVisibilityChange);
    observer.observe(card.current);

    return () => {
      observer.disconnect();
      window.removeEventListener('message', receiveMessage);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  return (
    <div ref={card} style={{
      position: 'relative',
      width: '100%',
      height: '100%',
      minHeight: compact ? 130 : 380,
      aspectRatio: '9 / 14',
      background: '#090D16',
      borderRadius: 'inherit',
      overflow: 'hidden',
    }}>
      {!started && <TikTokEmbed {...{ videoUrl, title, thumbnailUrl, compact }} />}
      {started && !failed && (
        <iframe
          ref={frame}
          src={playerOrigin + '/player/v1/' + id + '?autoplay=1&loop=1&force_muted=1&rel=0&music_info=0&description=0' + (compact ? '&controls=0' : '')}
          title={title || 'Video TikTok'}
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
          allow="autoplay; fullscreen"
          allowFullScreen
          onError={() => setFailed(true)}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }}
        />
      )}
      {failed && (
        <a
          href={videoUrl}
          target="_blank"
          rel="noopener noreferrer"
          style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: '#FDBA74', textAlign: 'center', padding: 8 }}
        >
          Xem trên TikTok
        </a>
      )}
    </div>
  );
}

export default function VisibleTikTok(props) {
  const id = extractVideoId(props.videoUrl);
  if (!id || typeof IntersectionObserver === 'undefined') return <TikTokEmbed {...props} />;
  return <VisiblePlayer key={id} id={id} {...props} />;
}
