import { useMemo } from 'react';
import type { Task, TaskHistoryItem } from '../types/mission';
import { formatHistoryLabel, gioVN } from '../utils/missionHelpers';

interface UpdateLogTabProps {
  tasks: Task[];
  loaded: boolean;
  onSelectTask: (id: string) => void;
}

export function UpdateLogTab({ tasks, loaded, onSelectTask }: UpdateLogTabProps) {
  const entries = useMemo(() => {
    const list: Array<{ task: Task; item: TaskHistoryItem }> = [];
    for (const t of tasks) {
      if (Array.isArray(t.lichSu)) {
        for (const h of t.lichSu) {
          list.push({ task: t, item: h });
        }
      }
    }
    list.sort((a, b) => (b.item.luc || '').localeCompare(a.item.luc || ''));
    return list;
  }, [tasks]);

  return (
    <section id="tab-nhat-ky">
      <div className="panel">
        <header>
          <h2>Nhật ký cập nhật kết quả</h2>
          <span className="chuthich" id="nk-dem">
            {entries.length ? `${entries.length} lần cập nhật` : ''}
          </span>
        </header>
        <div className="than">
          {entries.length > 0 ? (
            <ul className="nk" id="nk">
              {entries.slice(0, 300).map(({ task, item }, idx) => {
                const info = formatHistoryLabel(item);
                return (
                  <li key={`${task.id}-${idx}`}>
                    <time>{gioVN(item.luc)}</time>
                    <div>
                      <div className="dong1">
                        <button
                          type="button"
                          className="ma"
                          onClick={() => onSelectTask(task.id)}
                        >
                          {task.ma}
                        </button>
                        <span className={`pill ${info.xong ? 'xong' : 'dang'}`}>
                          <i className={`cham ${info.xong ? 'good' : 'neutral'}`} />
                          {info.label}
                        </span>
                        <span className="nguonvb">
                          {item.vb ? `Theo ${item.vb}` : 'Cập nhật thủ công'}
                        </span>
                      </div>
                      <p>{item.nd || task.noiDung}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : loaded ? (
            <p className="trong" id="nk-trong">
              Chưa có lần cập nhật nào. Mỗi lần cập nhật kết quả, thủ công hoặc từ văn bản báo cáo,
              được ghi lại ở đây.
            </p>
          ) : (
            <p className="trong">Đang tải…</p>
          )}
        </div>
      </div>
    </section>
  );
}
