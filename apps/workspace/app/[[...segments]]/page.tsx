import { Suspense } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect, notFound } from "next/navigation";
import { requireOfficer } from "../../lib/session";
import { getResource, publicMetadata } from "../../lib/resources";
import Library from "../../components/Library";
import SearchAgent from "../../components/SearchAgent";
import ResourceAdmin from "../../components/ResourceAdmin";
import DownloadButton from "../../components/DownloadButton";
import WorkspaceShell from "../../components/WorkspaceShell";
import type { Actor } from "../../lib/session";
import Icon from "../../components/Icon";
import RecentResources from "../../components/RecentResources";
import SummaryEditor from "../../components/SummaryEditor";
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
  const review = actor.mode === "review";
  const showChannelProbe =
    !review && actor.admin && process.env.CHOIR_AGENT_CHANNEL_PROBE === "1";
  let body: React.ReactNode, action: React.ReactNode;
  let title = "工作台",
    description = "查找资料，或上传新的文件。";
  const uploadLink = (
    <Link className="button primary upload-link" href="/admin/resources" prefetch={false}>
      <Icon name="upload" />
      <span>上传文件</span>
    </Link>
  );
  if (!path) {
    action = uploadLink;
    body = (
      <>
        <form className="home-search library-search" action="/library">
          <div className="search-field">
            <Icon name="search" />
            <input
              type="search"
              name="q"
              aria-label="搜索资料"
              placeholder="搜索文件名或关键词"
              maxLength={1000}
            />
          </div>
          <button type="submit" className="button primary">
            搜索
          </button>
        </form>
        <RecentResources />
      </>
    );
  } else if (["library", "scores", "handbook"].includes(path)) {
    title =
      path === "scores"
        ? "曲谱资料"
        : path === "handbook"
          ? "岗位与经验"
          : "资料档案";
    description =
      path === "scores"
        ? "查找曲谱与配套音频。"
        : path === "handbook"
          ? "查找岗位、流程与交接文件。"
          : "查找、下载与整理全部团内资料。";
    action = uploadLink;
    body = (
      <>
        {path === "library" && <SearchAgent />}
        <Library
          key={path}
          resources={[]}
          paginated
          category={path === "scores" ? "score" : path === "handbook" ? "handbook" : undefined}
        />
      </>
    );
  } else if (
    segments[0] === "library" &&
    segments[1] &&
    segments.length === 2
  ) {
    let resource;
    try {
      resource = await getResource(actor, segments[1], "header");
    } catch {
      notFound();
    }
    title = "文件详情";
    description = resource.filename;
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
              <dt>文件名称</dt>
              <dd>{resource.filename}</dd>
            </div>
            <div>
              <dt>文件大小</dt>
              <dd>{(resource.bytes / 1024 / 1024).toFixed(2)} MB</dd>
            </div>
            {resource.year && (
              <div>
                <dt>归档学年</dt>
                <dd>{resource.year}</dd>
              </div>
            )}
            {resource.version && (
              <div>
                <dt>当前版本</dt>
                <dd>{resource.version}</dd>
              </div>
            )}
          </dl>
          <Suspense fallback={<p role="status" className="muted">正在加载文件描述…</p>}>
            <FileSummary actor={actor} id={resource.id} />
          </Suspense>
          <DownloadButton
            id={resource.id}
            filename={resource.filename}
            className="button primary"
          >
            下载原件 ↓
          </DownloadButton>
        </article>
      </>
    );
  } else if (path === "tools") {
    title = "团务入口";
    description = "团内协作与常用文档。";
    body = (
      <div className="empty">
        <Icon name="grid" />
        <h2>还没有协作文档入口</h2>
        <p>需要查找已有文件，可前往资料档案；新的文件也可以直接上传归档。</p>
        <div className="actions">
          <a className="button primary" href="/library">
            前往资料档案
          </a>
          <a className="button secondary" href="/admin/resources">
            上传文件
          </a>
        </div>
      </div>
    );
  } else if (path === "admin/resources") {
    title = "上传文件";
    description = "选择原件、确认名称后上传。";
    body = <ResourceAdmin showChannelProbe={showChannelProbe} />;
  } else notFound();
  return (
    <WorkspaceShell
      path={path}
      name={actor.name}
      admin={actor.admin}
      review={review}
      publicUrl={
        process.env.PUBLIC_SITE_URL ||
        (process.env.NODE_ENV === "production"
          ? "https://www.ghowlchoir.top"
          : "http://127.0.0.1:4173")
      }
      title={title}
      description={description}
      action={action}
    >
      {body}
    </WorkspaceShell>
  );
}

async function FileSummary({ actor, id }: { actor: Actor; id: string }) {
  try {
    const resource = await getResource(actor, id, "summary");
    const { id: resourceId, category, summary, summaryRevision, summaryReviewRequired, documentVersion } = publicMetadata(resource);
    return <SummaryEditor
      resource={{ id: resourceId, category, summary, summaryRevision, summaryReviewRequired, documentVersion }}
      deferScoreDetails
    />;
  } catch {
    return <p role="status" className="muted">文件描述暂时无法加载，请刷新页面重试。</p>;
  }
}
