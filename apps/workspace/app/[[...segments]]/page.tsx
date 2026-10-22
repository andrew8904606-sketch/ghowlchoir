import { headers } from "next/headers";
import { redirect, notFound } from "next/navigation";
import { requireOfficer } from "../../lib/session";
import {
  getResource,
  resourcesFor,
  resourceIndexFor,
  publicMetadata,
} from "../../lib/resources";
import { resourceAllowed } from "../../lib/policy.mjs";
import Library from "../../components/Library";
import Logout from "../../components/Logout";
import PdfReader from "../../components/PdfReader";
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
  const nav = [
    ["", "工作台", "⌂"],
    ["library", "资料档案", "▤"],
    ["scores", "曲谱资料", "♩"],
    ["handbook", "岗位与经验", "✎"],
    ["tools", "团务入口", "↗"],
  ];
  let body: React.ReactNode;
  let title = "今天，也一起把事情做好。",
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
          <p>
            归档资料，接续经验。
            <br />
            让下一届的我们，从容接过这一棒。
          </p>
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
            <p>按权限下载，不提供在线预览</p>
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
          resources={list.filter((r) => r.category !== "score").slice(0, 3)}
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
        <p className="page-description">
          {score
            ? "曲谱仅供授权团干下载。请按使用范围保管，不向无权限人员转发。"
            : "只显示你有权访问的资料。可预览的历史文件在本站直接阅读。"}
        </p>
        <Library
          resources={
            path === "handbook"
              ? list.filter((r) => r.category === "handbook")
              : list
          }
          scores={score}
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
      if (!resourceAllowed(actor, resource, "preview")) notFound();
      body = (
        <>
          <a className="back-link" href={`/library/${resource.id}`}>
            ← 返回资料详情
          </a>
          <PdfReader id={resource.id} title={resource.title} filename={resource.filename} />
        </>
      );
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
            <span className="pill">
              {resource.previewMode === "pdf" ? "可站内预览" : "仅下载"}
            </span>
            <p>{resource.summary}</p>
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
              {resource.previewMode === "pdf" && resource.previewCurrent && (
                <a
                  className="button primary"
                  href={`/library/${resource.id}/preview`}
                >
                  在线预览 ↗
                </a>
              )}
              {resource.transferBlocked ? <p className="muted">此文件超过当前网站的4MiB传输上限，请联系管理员通过坚果云获取原件。</p> : <DownloadButton id={resource.id} filename={resource.filename} className="button secondary">下载原件 ↓</DownloadButton>}
            </div>
            <p className="muted">
              {resource.category === "score"
                ? "曲谱不生成站内预览或缩略图。"
                : "原件与阅读版由资料管理员同步维护。"}
            </p>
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
  } else if (path === "admin/resources" && actor.admin) {
    title = "让每一次归档，都清楚有据。";
    kicker = "资料管理 / ADMIN";
    body = (
      <>
        <div className="notice">
          <strong>
            {review ? "本地审查：登记与撤下示例" : "坚果云文件与后端索引"}
          </strong>
          <p>
            {review
              ? "仅影响本地会话，不读取或修改坚果云。"
              : "资料登记需要有效团干管理权限。曲谱不能开启预览。"}
          </p>
        </div>
        <ResourceAdmin
          resources={(await resourceIndexFor(actor)).map(publicMetadata)}
          review={review}
          department={actor.department}
        />
      </>
    );
  } else if (path === "admin/users" && actor.admin) {
    title = "权限随职责走，也随任期交接。";
    kicker = "身份与权限 / ACCESS";
    body = (
      <article className="document-detail">
        <h2>{review ? "示例团干身份" : "当前团干身份"}</h2>
        <dl>
          <div>
            <dt>身份</dt>
            <dd>{actor.name}</dd>
          </div>
          <div>
            <dt>部门</dt>
            <dd>
              {actor.department === "operations" ? "常务部" : actor.department}
            </dd>
          </div>
          <div>
            <dt>有效期</dt>
            <dd>
              {new Date(actor.validUntil).toLocaleString("zh-CN", {
                timeZone: "Asia/Shanghai",
              })}
            </dd>
          </div>
          <div>
            <dt>存储访问</dt>
            <dd>
              {review
                ? "仅本地示例；坚果云始终拒绝"
                : "有效团干身份 + 文件范围校验"}
            </dd>
          </div>
        </dl>
        <p>
          正式账号由管理员通过本地受控命令开通或撤销。网站不开放注册，也不提供共享账号。
        </p>
      </article>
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
              <a href="/admin/users">身份与权限</a>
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
            本地审查模式 · 仅示例资料 · 不连接坚果云
          </div>
        )}
        <main id="main" className="workspace-main">
          <p className="eyebrow">{kicker}</p>
          <h1>{title}</h1>
          {body}
        </main>
        <footer className="workspace-footer">
          中大东团 · 团内工作区<span>资料仅向有效团干身份按范围开放</span>
        </footer>
      </div>
    </div>
  );
}
