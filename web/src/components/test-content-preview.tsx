import "@/styles/test-content-preview.css";

export function TestContentPreview({
  values,
}: {
  values: Record<string, unknown>;
}) {
  const text = (key: string) => String(values[key] ?? "");
  const template = "promptTemplate" in values;
  const variables: Record<string, string> = {
    question: "示例题：2 + 2 等于多少？",
    options: "A. 3\nB. 4\nC. 5\nD. 6",
    verification_code: "DEMO42",
  };
  const prompt = text("promptTemplate").replace(
    /\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g,
    (match, key: string) => variables[key] ?? match,
  );
  return (
    <aside
      className="test-content-preview"
      aria-label={template ? "提示词实时预览" : "题目实时预览"}
    >
      <header>
        <span>LIVE PREVIEW</span>
        <h3>{template ? "实际发送内容示例" : "题目与答案预览"}</h3>
      </header>
      <p>仅预览，不保存，也不会调用模型。</p>
      {template ? (
        <>
          <pre>{prompt || "填写提示词后，在这里查看变量替换效果。"}</pre>
          <small>
            {values.slug === "pelican"
              ? "DEMO42 为预览校验码，执行时自动换成每轮独立校验码。"
              : "示例题目与选项仅用于预览；执行时替换为本轮题库内容。"}
          </small>
          <dl>
            <dt>默认输出上限</dt>
            <dd>
              {values.maxTokens === 0 || values.maxTokens === "0"
                ? "无上限"
                : text("maxTokens")
                  ? text("maxTokens") + " tokens"
                  : "未设置"}
            </dd>
          </dl>
          {text("referenceNotes") && (
            <section>
              <h4>参考答案 / 效果说明</h4>
              <p>{text("referenceNotes")}</p>
              <small>这段说明不会发送给模型。</small>
            </section>
          )}
        </>
      ) : (
        <>
          <span className="test-content-category">
            {text("category") || "题目分类"}
          </span>
          <h4>{text("name") || "题目标题"}</h4>
          <p className="test-content-question">
            {text("question") || "填写题目正文…"}
          </p>
          <ol>
            {["A", "B", "C", "D"].map((key) => (
              <li key={key} data-correct={text("correctAnswer") === key}>
                <b>{key}</b>
                <span>{text("option" + key) || "选项内容"}</span>
                {text("correctAnswer") === key && <small>标准答案</small>}
              </li>
            ))}
          </ol>
          <section>
            <h4>答案解析</h4>
            <p>{text("explanation") || "填写答案解析…"}</p>
          </section>
          <small>
            标准答案和解析只用于评分与报告，不会作为提示词发送给模型。保存后仅影响新创建的任务。
          </small>
        </>
      )}
    </aside>
  );
}
