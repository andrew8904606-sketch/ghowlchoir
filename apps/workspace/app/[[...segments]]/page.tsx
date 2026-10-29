import { headers } from "next/headers";
import { redirect, notFound } from "next/navigation";
import { requireOfficer } from "../../lib/session";
import {
  getResource,
  resourcesFor,
  publicMetadata,
} from "../../lib/resources";
import Library from "../../components/Library";
import Logout from "../../components/Logout";
import ResourceAdmin from "../../components/ResourceAdmin";
import DownloadButton from "../../components/DownloadButton";
export const dynamic = "force-dynamic";
export default async function Workspace({
  params,
}: {
  params: Promise<{ segments?: string[] }>;
}) {
  let actor;
  try {
    actor = await requireOfficer(await headers());
  } catch {
    redirect("/login");
  }
  const { segments = [] } = await params;
  const path = segments.join("/");
  const list = (await resourcesFor(actor)).map(publicMetadata);
  const review = actor.mode === "review";
  const showChannelProbe = !review && actor.admin && process.env.CHOIR_AGENT_CHANNEL_PROBE === "1";
  const nav = [
    ["", "工作台", "⌂"],
    ["library", "资料档案", "▤"],
    ["scores", "曲谱资料", "♩"],
    ["handbook", "岗位与经验", "✎"],
    ["tools", "团务入口", "↗"],
  ];
  let body: React.ReactNode;
  let title = "",
    kicker = "工作台 / OUR WORKSPACE";
  if (!path) {
    body = (
      <>
        <div className="welcome-note">
          <span className="eyebrow">有爱 · 专业 · 传承</span>
          <h2>
            舞台背后，
            <br />
            每一份认真都有回声。
          </h2>
          <span aria-hidden="true">♫</span>
        </div>
        <div className="workspace-shortcuts">
          <a href="/library">
            <b>
              资料档案 <span>↗</span>
            </b>
            <p>往届策划、工作纪要与历史文件</p>
            <small>
              {list.filter((r) => r.category !== "score").length} 份可访问资料
            </small>
          </a>
          <a href="/scores">
            <b>
              曲谱资料 <span>↗</span>
            </b>
            <p>曲目总谱与配套演出资料</p>
            <small>
              {list.filter((r) => r.category === "score").length} 份可访问资料
            </small>
          </a>
          <a href="/handbook">
            <b>
              岗位与经验 <span>↗</span>
            </b>
            <p>把做过的事，变成可以传承的方法</p>
            <small>职责 · 流程 · 交接</small>
          </a>
        </div>
        <div className="block-heading">
          <h2>最近归档</h2>
          <a href="/library">查看全部 ↗</a>
        </div>
        <Library
          resources={list.slice(0, 3)} compact showChannelProbe={showChannelProbe}
        />
      </>
    );
  } else if (path === "library" || path === "scores" || path === "handbook") {
    const score = path === "scores";
    title = score
      ? "把每一份乐谱，交给需要的人。"
      : path === "handbook"
        ? "经验，值得被好好传下去。"
        : "让重要的资料，都有归处。";
    kicker = score
      ? "曲谱资料 / SCORES"
      : path === "handbook"
        ? "岗位与经验 / HANDBOOK"
        : "资料档案 / ARCHIVE";
    body = (
      <>
        <Library
          resources={
            path === "handbook"
              ? list.filter((r) => r.category === "handbook")
              : list
          }
          scores={score}
          showChannelProbe={showChannelProbe}
        />
      </>
    );
  } else if (segments[0] === "library" && segments[1] && segments.length <= 3) {
    let resource;
    try {
      resource = await getResource(actor, segments[1]);
    } catch {
      notFound();
    }
    title = resource.title;
    kicker = "资料档案 / DOCUMENT";
    if (segments[2] === "preview") {
      notFound();
    } else if (segments.length === 2) {
      body = (
        <>
          <a
            className="back-link"
            href={resource.category === "score" ? "/scores" : "/library"}
          >
            ← 返回资料列表
          </a>
          <article className="document-detail">
            <dl>
              <div>
                <dt>归档学年</dt>
                <dd>{resource.year}</dd>
              </div>
              <div>
                <dt>当前版本</dt>
                <dd>{resource.version}</dd>
              </div>
              <div>
                <dt>访问范围</dt>
                <dd>{resource.department === "private" ? "指定管理员" : "授权团干"}</dd>
              </div>
              <div>
                <dt>文件名称</dt>
                <dd>{resource.filename}</dd>
              </div>
            </dl>
            <div className="actions">
              <DownloadButton id={resource.id} filename={resource.filename} className="button secondary">下载原件 ↓</DownloadButton>
            </div>
          </article>
        </>
      );
    } else notFound();
  } else if (path === "tools") {
    title = "团务常用入口，放在一起。";
    kicker = "团务入口 / TOOLS";
    body = (
      <div className="empty">
        <span>↗</span>
        <h2>协作文档尚未登记</h2>
        <p>
          正式接入后，将在这里显示你有权访问的腾讯文档。
          <br />
          文档仍需在腾讯文档端向指定人员授权。
        </p>
      </div>
    );
  } else if (path === "admin/resources") {
    title = "让每一次归档，都清楚有据。";
    kicker = "资料管理 / ADMIN";
    body = (
      <>
        <ResourceAdmin showChannelProbe={showChannelProbe} />
      </>
    );
  } else notFound();
  return (
    <div className="workspace-shell">
      <a className="skip" href="#main">
        跳到正文
      </a>
      <aside className="sidebar">
        <a className="workspace-brand" href="/">
          <img src="/assets/icon.png" width="40" height="40" alt="" />
          <span>
            中大东团<small>团内工作区</small>
          </span>
        </a>
        <span className="sidebar-label">一起，把事情做好</span>
        <nav aria-label="工作区导航">
          {nav.map(([href, label, icon]) => (
            <a
              href={`/${href}`}
              key={href}
              aria-current={path === href ? "page" : undefined}
            >
              <span aria-hidden="true">{icon}</span>
              {label}
            </a>
          ))}
        </nav>
        {actor.admin && (
          <>
            <span className="sidebar-label">团务管理</span>
            <nav aria-label="管理导航">
              <a href="/admin/resources">资料管理</a>
            </nav>
          </>
        )}
        <div className="sidebar-bottom">
          <a href={process.env.PUBLIC_SITE_URL || (process.env.NODE_ENV === "production" ? "https://www.ghowlchoir.top" : "http://127.0.0.1:4173")}>
            ← 回到公开官网
          </a>
          <span>有爱 · 专业 · 传承</span>
        </div>
      </aside>
      <div className="workspace-body">
        <header className="workspace-top">
          <span>{actor.name}</span>
          <Logout review={review} />
        </header>
        {review && (
          <div className="review-banner">
            本地审查模式 · 仅示例资料 · 不连接正式文件存储
          </div>
        )}
        <main id="main" className="workspace-main">
          <p className="eyebrow">{kicker}</p>
          {title && <h1>{title}</h1>}
          {body}
        </main>
        <footer className="workspace-footer">
          中大东团 · 团内工作区<span>资料仅向有效团干身份按范围开放</span>
        </footer>
      </div>
    </div>
  );
}
