import { headers } from "next/headers";
import { redirect, notFound } from "next/navigation";
import { requireOfficer } from "../../lib/session";
import { getResource, resourcesFor, publicMetadata } from "../../lib/resources";
import Library from "../../components/Library";
import SearchAgent from "../../components/SearchAgent";
import ResourceAdmin from "../../components/ResourceAdmin";
import DownloadButton from "../../components/DownloadButton";
import WorkspaceShell from "../../components/WorkspaceShell";
import Icon from "../../components/Icon";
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
  const list = (await resourcesFor(actor)).map(publicMetadata);
  const review = actor.mode === "review";
  const showChannelProbe =
    !review && actor.admin && process.env.CHOIR_AGENT_CHANNEL_PROBE === "1";
  let body: React.ReactNode, action: React.ReactNode;
  let title = "工作台",
    description = "查找资料，或上传新的文件。";
  const uploadLink = (
    <a className="button primary upload-link" href="/admin/resources">
      <Icon name="upload" />
      <span>上传文件</span>
    </a>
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
        <div className="overview-strip">
          <span>
            全部资料 <strong>{list.length}</strong> 份
          </span>
          <span>
            其中曲谱{" "}
            <strong>{list.filter((r) => r.category === "score").length}</strong>{" "}
            份
          </span>
          <span>
            岗位与经验{" "}
            <strong>
              {list.filter((r) => r.category === "handbook").length}
            </strong>{" "}
            份
          </span>
        </div>
        <div className="block-heading">
          <h2>最近上传</h2>
          <a className="text-button" href="/library">
            查看全部 <Icon name="arrow" />
          </a>
        </div>
        <Library
          resources={[...list]
            .sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated))
            .slice(0, 5)}
          compact
        />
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
        resources={
          path === "handbook"
            ? list.filter((r) => r.category === "handbook")
            : list
        }
        scores={path === "scores"}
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
      resource = await getResource(actor, segments[1]);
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
          <SummaryEditor resource={publicMetadata(resource)} />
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
