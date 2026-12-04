import { Check } from 'lucide-react';

export default function PaperIllustration() {
  return (
    <div className="paper-art" aria-hidden="true">
      <div className="paper-shadow" />
      <div className="notebook-back">
        <i />
        <i />
        <i />
      </div>
      <div className="notebook-page">
        <div className="notebook-spine">
          {Array.from({ length: 6 }, (_, i) => (
            <i key={i} />
          ))}
        </div>
        <div className="paper-content">
          <div className="paper-heading">과제 초안</div>
          <div className="paper-rule" />
          <div className="paper-line long" />
          <div className="paper-line mid" />
          <div className="paper-marked">
            <div className="paper-line" />
          </div>
          <div className="paper-line long" />
          <div className="paper-line short" />
          <div className="paper-line mid" />
        </div>
      </div>
      <div className="pencil">
        <i />
      </div>
      <div className="paper-annotation">
        <Check size={17} strokeWidth={3} />
        <span>문장 점검</span>
      </div>
    </div>
  );
}
