'use client';

import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';
import { Download, X } from 'lucide-react';
import styles from './InstallControl.module.css';

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

type InstallNavigator = Navigator & {
  standalone?: boolean;
  install?(): Promise<unknown>;
};
type Mode = 'loading' | 'hidden' | 'native' | 'manual' | 'prompting';
const marker = 'writecheck.install.confirmed';
const listeners = new Set<() => void>();
let deferred: InstallPrompt | null = null;
let state: Mode = 'loading';
let confirmed = false;
let prompting = false;
let webInstallUnavailable = false;
let display: MediaQueryList | null = null;

function notify() {
  const nav = navigator as InstallNavigator;
  const next: Mode =
    confirmed || display?.matches || nav.standalone
      ? 'hidden'
      : prompting
        ? 'prompting'
        : deferred ||
            (!webInstallUnavailable &&
              window.isSecureContext &&
              typeof nav.install === 'function')
          ? 'native'
          : 'manual';
  if (state === next) return;
  state = next;
  listeners.forEach((notifySubscriber) => notifySubscriber());
}

function markInstalled(yes: boolean) {
  confirmed = yes;
  if (yes) deferred = null;
  try {
    if (yes) localStorage.setItem(marker, '1');
    else localStorage.removeItem(marker);
  } catch {
    /* Private browsing can disable persistent preferences. */
  }
  notify();
}

// Keep the browser's one-shot event across client-side page navigation.
if (typeof window !== 'undefined') {
  if (window.isSecureContext && 'serviceWorker' in navigator) {
    const register = () => {
      void navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .catch(() => {});
    };
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
  }
  display = window.matchMedia(
    '(display-mode: standalone), (display-mode: minimal-ui), (display-mode: window-controls-overlay)',
  );
  try {
    confirmed = localStorage.getItem(marker) === '1';
  } catch {
    /* In-memory state still works. */
  }
  display.addEventListener('change', notify);
  window.addEventListener('appinstalled', () => markInstalled(true));
  window.addEventListener('beforeinstallprompt', (raw) => {
    raw.preventDefault();
    deferred = raw as InstallPrompt;
    // A fresh eligibility event also covers a previously uninstalled app.
    markInstalled(false);
  });
  window.addEventListener('storage', (event) => {
    if (event.key === marker || event.key === null) {
      confirmed = event.newValue === '1';
      notify();
    }
  });
  notify();
}

const subscribe = (change: () => void) => {
  listeners.add(change);
  return () => {
    listeners.delete(change);
  };
};
const snapshot = () => state;
const serverSnapshot = (): Mode => 'loading';

interface Guide {
  device: string;
  steps: string[];
  url?: string;
}
const chromeHelp =
  'https://support.google.com/chrome/answer/9658361?hl=ko&co=GENIE.Platform%3D';
function instructions(): Guide {
  const ua = navigator.userAgent;
  const ios =
    /iPhone|iPod|iPad/i.test(ua) ||
    (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua));
  const android = /Android/i.test(ua);
  if (/KAKAOTALK|Instagram|FBAN|FBAV|NAVER\(inapp|; wv\)/i.test(ua))
    return {
      device: '앱 안의 브라우저',
      steps: [
        '브라우저 메뉴에서 ‘다른 브라우저로 열기’를 선택하세요. 메뉴가 없으면 페이지 주소를 복사하세요.',
        ios
          ? 'Safari에서 이 페이지를 연 뒤 공유 메뉴의 ‘홈 화면에 추가’를 선택하세요.'
          : 'Chrome에서 이 페이지를 연 뒤 메뉴의 설치 또는 홈 화면 추가 항목을 선택하세요.',
      ],
    };
  if (ios && /CriOS/.test(ua))
    return {
      device: 'iPhone·iPad Chrome',
      steps: [
        '주소 표시줄 옆 공유 버튼을 누르세요.',
        '‘홈 화면에 추가’를 선택한 뒤 이름을 확인하고 ‘추가’를 누르세요.',
      ],
      url: chromeHelp + 'iOS',
    };
  if (ios)
    return {
      device: 'iPhone·iPad Safari',
      steps: [
        /FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua)
          ? '이 페이지를 Safari에서 열고 공유 메뉴를 누르세요.'
          : 'Safari의 공유 버튼을 누르세요. 주소 표시줄 모양에 따라 페이지 메뉴 안에 ‘공유’가 있습니다.',
        '목록을 내려 ‘홈 화면에 추가’를 누르세요. 항목이 없으면 ‘동작 편집’에서 추가하세요.',
        '‘웹 앱으로 열기’가 보이면 켜고, 오른쪽 위 ‘추가’를 누르세요.',
      ],
      url: 'https://support.apple.com/ko-kr/guide/iphone/iphea86e5236/ios',
    };
  if (android && /SamsungBrowser/i.test(ua))
    return {
      device: '삼성 인터넷',
      steps: [
        '하단 메뉴에서 ‘현재 페이지 추가’를 누르세요.',
        '‘홈 화면’을 선택하고 ‘추가’를 누르세요.',
      ],
      url: 'https://www.samsungsvc.co.kr/solution/36791',
    };
  if (android && /Firefox/i.test(ua))
    return {
      device: 'Android Firefox',
      steps: [
        '주소 표시줄의 메뉴에서 ‘설치’ 또는 ‘홈 화면에 추가’를 누르세요.',
        '홈 화면에 추가할 아이콘을 확인하고 추가하세요.',
      ],
      url: 'https://support.mozilla.org/kb/use-web-apps-firefox-android',
    };
  if (android)
    return {
      device: 'Android Chrome',
      steps: [
        /Chrome/.test(ua) && !/EdgA|OPR/.test(ua)
          ? '주소 표시줄 오른쪽의 더보기 메뉴를 누르세요.'
          : 'Chrome에서 이 페이지를 연 뒤 더보기 메뉴를 누르세요.',
        '‘설치 및 바로가기 만들기’에서 ‘설치’를 누르세요. ‘홈 화면에 추가’로 표시될 수도 있습니다.',
      ],
      url: chromeHelp + 'Android',
    };
  if (/Edg\//.test(ua))
    return {
      device: 'Microsoft Edge',
      steps: [
        '오른쪽 위 메뉴에서 ‘기타 도구’의 ‘앱’을 여세요.',
        '‘이 사이트를 앱으로 설치’를 선택해 설치하세요.',
      ],
      url: 'https://support.microsoft.com/edge/install-manage-or-uninstall-apps-in-microsoft-edge',
    };
  if (
    /Macintosh/.test(ua) &&
    /Safari/.test(ua) &&
    !/Chrome|Chromium|OPR/.test(ua)
  )
    return {
      device: 'Mac Safari',
      steps: [
        'macOS Sonoma 이상에서 Safari의 ‘파일’ 메뉴를 여세요.',
        '‘Dock에 추가’를 선택하고 ‘추가’를 누르세요.',
      ],
      url: 'https://support.apple.com/ko-kr/104996',
    };
  if (/Chrome|Chromium/.test(ua) && !/OPR/.test(ua))
    return {
      device: '데스크톱 Chrome',
      steps: [
        '오른쪽 위 메뉴에서 ‘전송, 저장, 공유’를 여세요.',
        '‘페이지를 앱으로 설치’를 선택하고 설치하세요.',
      ],
      url: chromeHelp + 'Desktop',
    };
  return {
    device: '다른 브라우저',
    steps: [
      '이 페이지의 주소를 복사해 Chrome이나 Edge에서 여세요.',
      '주소 표시줄의 설치 아이콘이나 브라우저 메뉴의 앱 설치 항목을 선택하세요.',
    ],
  };
}

function InstallGuide({
  close,
  canPrompt,
  install,
}: {
  close(): void;
  canPrompt: boolean;
  install(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const guide = instructions();
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    const previous = document.activeElement;
    el.showModal();
    return () => {
      if (el.open) el.close();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <dialog
      ref={dialog}
      aria-labelledby={id}
      className={styles.dialog}
      onCancel={close}
    >
      <header>
        <img src="/icon-192.png" alt="" width="42" height="42" />
        <h2 id={id}>WRITE CHECK 설치</h2>
        <button
          type="button"
          className={styles.dismiss}
          aria-label="닫기"
          onClick={close}
        >
          <X size={20} aria-hidden />
        </button>
      </header>
      <p>{guide.device}</p>
      <ol>
        {guide.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      {guide.url && (
        <a
          className={styles.source}
          href={guide.url}
          target="_blank"
          rel="noopener noreferrer"
        >
          브라우저 공식 안내 (새 창)
        </a>
      )}
      <button
        type="button"
        className={styles.confirm}
        onClick={canPrompt ? install : close}
      >
        {canPrompt ? '지금 설치' : '확인'}
      </button>
    </dialog>,
    document.body,
  );
}

export default function InstallControl() {
  const mode = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const [guideOpen, setGuideOpen] = useState(false);
  async function install() {
    if (prompting || state === 'hidden') return;
    const event = deferred;
    const nav = navigator as InstallNavigator;
    const webInstall =
      !webInstallUnavailable &&
      window.isSecureContext &&
      typeof nav.install === 'function';
    if (!event && !webInstall) {
      setGuideOpen(true);
      return;
    }
    setGuideOpen(false);
    if (!webInstall) deferred = null;
    prompting = true;
    notify();
    try {
      if (webInstall) {
        await nav.install!();
        markInstalled(true);
      } else if (event) {
        await event.prompt();
        if ((await event.userChoice).outcome === 'accepted')
          markInstalled(true);
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        if (webInstall) webInstallUnavailable = true;
        setGuideOpen(true);
      }
    } finally {
      prompting = false;
      notify();
    }
  }
  if (mode === 'hidden' || mode === 'loading') return null;
  return (
    <>
      <button
        type="button"
        className={styles.trigger}
        disabled={mode === 'prompting'}
        aria-haspopup="dialog"
        onClick={install}
      >
        <Download size={16} aria-hidden />앱 설치
      </button>
      {guideOpen && (
        <InstallGuide
          close={() => setGuideOpen(false)}
          canPrompt={mode === 'native'}
          install={install}
        />
      )}
    </>
  );
}
