export default function NotFound() {
  return (
    <main className="standalone-error">
      <p className="eyebrow">404 / 暂无可访问内容</p>
      <h1>这份资料，暂时无法打开。</h1>
      <p>资料可能已归档、撤下，或不在你的访问范围内。</p>
      <a className="button primary" href="/">
        返回工作台
      </a>
    </main>
  );
}
