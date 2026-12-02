import { useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import './duel-cinematic.css';

export default function DuelCinematic({ presentation, phase, onSkip, children }) {
  const dialog = useRef(null);
  const skip = useRef(null);
  const description = useId();
  const { title, subtitle, role, side, type, round } = presentation;
  const artwork = role ? `/assets/duel/cinematic-${role}.webp` : '/assets/duel/courtyard.webp';

  useLayoutEffect(() => {
    const modal = dialog.current;
    const previousFocus = document.activeElement;
    const { documentElement, body } = document;
    const pageOverflow = documentElement.style.overflow;
    const bodyOverflow = body.style.overflow;
    modal.showModal();
    documentElement.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    skip.current.focus({ preventScroll: true });

    return () => {
      modal.close();
      documentElement.style.overflow = pageOverflow;
      body.style.overflow = bodyOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, []);

  return createPortal(
    <dialog ref={dialog} className="duel-cinematic" aria-label="交手特写" aria-describedby={description}
      data-phase={phase} data-role={role ?? undefined} data-side={side ?? undefined} data-type={type}
      onCancel={event => { event.preventDefault(); onSkip(); }}>
      <p id={description} className="duel-cinematic__description">
        {round ? `第 ${round} 回合，` : ''}{title}
      </p>
      <div className="duel-cinematic__stage">{children}</div>
      {phase === 'intro' && <div className="duel-cinematic__intro" aria-hidden="true">
        <img className="duel-cinematic__art" src={artwork} alt=""/>
        <div className="duel-cinematic__wash"/>
        <div className="duel-cinematic__edge"/>
        <div className="duel-cinematic__heading">
          {round > 0 && <span className="duel-cinematic__round">第 {round} 回合</span>}
          <strong className="duel-cinematic__title">{title}</strong>
          {subtitle && <span className="duel-cinematic__subtitle">{subtitle}</span>}
        </div>
      </div>}
      {['parry', 'impact'].includes(phase) && <div key={phase} className="duel-cinematic__strike-light" aria-hidden="true"/>}
      <div className="duel-cinematic__frame" aria-hidden="true"/>
      <button ref={skip} className="duel-cinematic__skip" type="button" onClick={onSkip}>
        <span aria-hidden="true">»</span> 跳过演出 <kbd aria-hidden="true">Esc</kbd>
      </button>
    </dialog>,
    document.body
  );
}
