import { DEVLOG } from '../devlog.ts';
import { Modal } from './play/Modal.tsx';

export function WhatsNew({ onClose }: { onClose(): void }) {
  return (
    <Modal title="What's new" onClose={onClose}>
      <div className="play-menu-body whats-new">
        {DEVLOG.map((v) => (
          <section key={v.version}>
            <h3>
              {v.version} <span className="play-dim">· {v.date}</span>
            </h3>
            <ul>
              {v.changes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}
