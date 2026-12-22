import {useState, type KeyboardEvent} from "react";
import {Button, Icon, Text} from "@gravity-ui/uikit";
import {Xmark} from "@gravity-ui/icons";
import {useTranslation} from "react-i18next";
import {useChatStore, type ChatSource} from "../../store/chatStore";
import {useSearchStore} from "../../store/searchStore";

/**
 * Чат с агентом (VSV-REQ-00022): сессионная история в памяти, стриминг
 * ответа, инструменты (search_documents и др.), блок «Источники» с переходом
 * к документу, превью маскирования и отмена.
 */
export function ChatPanel() {
  const {t} = useTranslation();
  const [input, setInput] = useState("");
  const messages = useChatStore((s) => s.messages);
  const running = useChatStore((s) => s.running);
  const notice = useChatStore((s) => s.notice);
  const maskPreview = useChatStore((s) => s.maskPreview);
  const send = useChatStore((s) => s.send);
  const cancel = useChatStore((s) => s.cancel);
  const clear = useChatStore((s) => s.clear);
  const confirmMasked = useChatStore((s) => s.confirmMasked);
  const cancelMasked = useChatStore((s) => s.cancelMasked);

  const openSource = (source: ChatSource) => {
    const targetSource = source.ulid
      ? "registry"
      : source.docId
        ? "open"
        : "file";
    void useSearchStore.getState().openResult({
      source: targetSource,
      path: source.path,
      title: source.title,
      snippet: "",
      ulid: source.ulid,
      docId: source.docId,
      rootId: source.rootId,
      line: source.line,
      column: source.column,
      matchLength: source.matchLength,
    });
  };

  const submit = async () => {
    const text = input;
    if (text.trim() === "" || running) return;
    const ok = await send(text);
    if (ok) setInput("");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  };

  return (
    <div className="assistant-chat">
      <div className="assistant-chat__toolbar">
        <Text variant="caption-2" color="secondary">
          {t("assistant.chat.hint")}
        </Text>
        <Button view="flat" size="xs" onClick={clear} disabled={messages.length === 0 && !running}>
          {t("assistant.chat.clear")}
        </Button>
      </div>

      {messages.length === 0 && (
        <Text variant="caption-2" color="secondary">
          {t("assistant.chat.empty")}
        </Text>
      )}

      <div className="assistant-chat__messages">
        {messages.map((entry) => (
          <div
            key={entry.id}
            className={`assistant-chat__message assistant-chat__message--${entry.role}`}
          >
            <div className="assistant-chat__role">
              {entry.role === "user" ? t("assistant.chat.you") : t("assistant.chat.agent")}
              {entry.cancelled && <span> · {t("assistant.chat.cancelledMark")}</span>}
            </div>
            {entry.tools && entry.tools.length > 0 && (
              <div className="assistant-chat__tools">
                {[...new Set(entry.tools)].map((name) => (
                  <span key={name} className="assistant-search__badge">
                    {name}
                  </span>
                ))}
              </div>
            )}
            {entry.content && (
              <div className="assistant-chat__content">{entry.content}</div>
            )}
            {entry.error && (
              <Text variant="caption-2" color="danger" className="assistant-panel__error">
                {entry.error}
              </Text>
            )}
            {entry.unconfirmedCitation && (
              <Text variant="caption-2" color="warning">
                {t("assistant.chat.unconfirmedCitation")}
              </Text>
            )}
            {entry.sources && entry.sources.length > 0 && (
              <div className="assistant-chat__sources">
                <Text variant="caption-2" color="secondary">
                  {t("assistant.chat.sources")}
                </Text>
                {entry.sources.map((source, index) => (
                  <button
                    key={`${source.path}-${source.ulid ?? index}`}
                    type="button"
                    className="assistant-chat__source"
                    onClick={() => openSource(source)}
                  >
                    {source.title}
                    {source.path && source.path !== source.title ? ` — ${source.path}` : ""}
                    {source.ulid ? ` (${source.ulid})` : ""}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {maskPreview && !running && (
        <div className="assistant-chat__mask">
          <Text variant="subheader-1">{t("assistant.chat.maskTitle")}</Text>
          <Text variant="caption-2" color="secondary">
            {t("assistant.chat.maskHint", {count: maskPreview.entities})}
          </Text>
          <pre className="assistant-chat__masked">{maskPreview.maskedText}</pre>
          <div className="assistant-chat__mask-actions">
            <Button view="action" size="s" onClick={() => void confirmMasked()}>
              {t("assistant.chat.maskConfirm")}
            </Button>
            <Button view="flat" size="s" onClick={cancelMasked}>
              {t("assistant.chat.maskCancel")}
            </Button>
          </div>
        </div>
      )}

      {running && (
        <div className="assistant-search__stage">
          <Text variant="caption-2" color="secondary">
            {t("assistant.chat.running")}
          </Text>
          <Button view="flat" size="xs" onClick={cancel}>
            <Icon data={Xmark} size={12} />
            {t("assistant.chat.stop")}
          </Button>
        </div>
      )}

      {notice && !running && (
        <Text
          variant="caption-2"
          color={notice.key === "assistant.chat.noTools" || notice.key === "assistant.chat.error" ? "danger" : "secondary"}
          className={notice.key === "assistant.chat.error" ? "assistant-panel__error" : undefined}
        >
          {t(notice.key, notice.params ?? {})}
        </Text>
      )}

      <div className="assistant-chat__compose">
        <textarea
          className="assistant-chat__input"
          value={input}
          rows={2}
          aria-label={t("assistant.chat.placeholder")}
          placeholder={t("assistant.chat.placeholder")}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={onKeyDown}
          disabled={running || maskPreview !== null}
        />
        <Button
          view="action"
          size="s"
          onClick={() => void submit()}
          disabled={running || input.trim() === "" || maskPreview !== null}
        >
          {t("assistant.chat.send")}
        </Button>
      </div>
    </div>
  );
}
