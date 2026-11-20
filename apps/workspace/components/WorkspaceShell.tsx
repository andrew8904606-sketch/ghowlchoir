"use client";
import Link from "next/link";
import { useRef, type ReactNode } from "react";
import Icon, { type IconName } from "./Icon";
import Logout from "./Logout";

const navigation: {
  path: string;
  label: string;
  short: string;
  icon: IconName;
}[] = [
  { path: "", label: "工作台", short: "工作台", icon: "home" },
  { path: "library", label: "资料档案", short: "资料", icon: "files" },
  { path: "scores", label: "曲谱资料", short: "曲谱", icon: "music" },
  { path: "handbook", label: "岗位与经验", short: "岗位", icon: "people" },
  { path: "tools", label: "团务入口", short: "团务", icon: "grid" },
];
export default function WorkspaceShell({
  path,
  name,
  admin,
  review,
  publicUrl,
  title,
  description,
  action,
  children,
}: {
  path: string;
  name: string;
  admin: boolean;
  review: boolean;
  publicUrl: string;
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const menu = useRef<HTMLDialogElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const active = path === "admin/wechat-codes"
    ? path
    : path.startsWith("admin/")
    ? "admin/resources"
    : path.split("/")[0];
  const section =
    active === "admin/resources"
      ? "资料管理"
      : active === "admin/wechat-codes"
        ? "微信群活码"
        : active === "security"
        ? "账号与登录安全"
        : navigation.find((item) => item.path === active)?.label || title;
  const brand = (
    <a className="workspace-brand" href="/">
      <img src="/assets/icon.png" width="48" height="48" alt="" />
      <span>
        中大东团<small>团内工作区</small>
      </span>
    </a>
  );
  const links = (
    <>
      <nav aria-label="工作区导航">
        {navigation.map((item) => (
          <Link
            prefetch={false}
            href={`/${item.path}`}
            key={item.path}
            onClick={() => menu.current?.close()}
            aria-current={active === item.path ? "page" : undefined}
          >
            <Icon name={item.icon} />
            {item.label}
          </Link>
        ))}
      </nav>
      {admin && (
        <div className="management-nav">
          <p className="sidebar-label">管理</p>
          <nav aria-label="管理导航">
            <Link
              prefetch={false}
              onClick={() => menu.current?.close()}
              href="/admin/resources"
              aria-current={active === "admin/resources" ? "page" : undefined}
            >
              <Icon name="folder" />
              资料管理
            </Link>
            {!review && (
              <Link prefetch={false} onClick={() => menu.current?.close()} href="/admin/wechat-codes" aria-current={active === "admin/wechat-codes" ? "page" : undefined}>
                <Icon name="qr" />
                微信群活码
              </Link>
            )}
          </nav>
        </div>
      )}
    </>
  );
  return (
    <div className="workspace-shell">
      <a className="skip" href="#main">
        跳到正文
      </a>
      <aside className="sidebar">
        {brand}
        {links}
        <div className="sidebar-bottom">
          <a href={publicUrl}>
            <Icon name="external" />
            返回官网 ↗
          </a>
          <span>有爱 · 专业 · 传承</span>
        </div>
      </aside>
      <header className="mobile-header">
        {brand}
        <button
          ref={menuButton}
          type="button"
          className="icon-button"
          aria-label="打开工作区导航"
          aria-haspopup="dialog"
          onClick={() => menu.current?.showModal()}
        >
          <Icon name="menu" />
        </button>
      </header>
      <dialog
        ref={menu}
        className="mobile-menu"
        aria-label="工作区导航菜单"
        onClose={() => menuButton.current?.focus()}
        onClick={(event) => {
          if (event.target === event.currentTarget) menu.current?.close();
        }}
      >
        <div className="mobile-menu-heading">
          <strong>工作区导航</strong>
          <button
            className="icon-button"
            type="button"
            aria-label="关闭工作区导航"
            onClick={() => menu.current?.close()}
          >
            <Icon name="close" />
          </button>
        </div>
        {links}
        <div className="mobile-account">
          <span>{name}</span>
          <Logout review={review} />
          <a className="text-button" href={publicUrl}>
            返回官网 ↗
          </a>
        </div>
      </dialog>
      <div className="workspace-body">
        <header className="workspace-top">
          <div className="breadcrumb">
            <a href="/">工作区</a>
            <span>/</span>
            <strong>{section}</strong>
          </div>
          <div className="workspace-account">
            <span className="account-avatar" aria-hidden="true">
              团
            </span>
            <span>{name}</span>
            <Logout review={review} />
          </div>
        </header>
        {review && (
          <div className="review-banner">
            本地审查模式 · 仅示例资料 · 不连接正式文件存储
          </div>
        )}
        <main id="main" className="workspace-main">
          <header className="page-heading">
            <div>
              <h1>{title}</h1>
              {description && <p>{description}</p>}
            </div>
            {action}
          </header>
          {children}
        </main>
        <footer className="workspace-footer">中大东团 · 团内工作区</footer>
      </div>
      <nav className="mobile-bottom-nav" aria-label="快捷导航">
        {navigation.map((item) => (
          <Link
            prefetch={false}
            href={`/${item.path}`}
            key={item.path}
            onClick={() => menu.current?.close()}
            aria-current={active === item.path ? "page" : undefined}
          >
            <span>
              <Icon name={item.icon} />
            </span>
            {item.short}
          </Link>
        ))}
      </nav>
    </div>
  );
}
