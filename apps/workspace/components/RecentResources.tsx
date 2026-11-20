"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Icon from "./Icon";
import Library from "./Library";
import type { Resource } from "../lib/resources";

type Overview = {
  items: Resource[];
  total: number;
  scores: number;
  handbooks: number;
};

export default function RecentResources() {
  const [overview, setOverview] = useState<Overview>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    void fetch("/api/resources?view=overview", { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("OVERVIEW_UNAVAILABLE");
        const data: Overview = await response.json();
        if (!controller.signal.aborted) setOverview(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [retry]);

  return (
    <>
      <div className="overview-strip">
        <span>全部资料 <strong>{overview?.total ?? "—"}</strong> 份</span>
        <span>其中曲谱 <strong>{overview?.scores ?? "—"}</strong> 份</span>
        <span>岗位与经验 <strong>{overview?.handbooks ?? "—"}</strong> 份</span>
      </div>
      <div className="block-heading">
        <h2>最近上传</h2>
        <Link className="text-button" href="/library" prefetch={false}>
          查看全部 <Icon name="arrow" />
        </Link>
      </div>
      {overview ? <Library resources={overview.items} compact /> : error ? (
        <p role="alert">最近上传的资料暂时无法加载。 <button type="button" className="text-button" onClick={() => setRetry(value => value + 1)}>重试</button></p>
      ) : <p role="status" className="muted">正在加载最近上传的资料…</p>}
    </>
  );
}
