from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parent


class SiteParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.ids: set[str] = set()
        self.local_references: set[str] = set()

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attributes = dict(attrs)
        if element_id := attributes.get("id"):
            self.ids.add(element_id)

        attribute = "href" if tag == "link" else "src" if tag in {"img", "script"} else None
        if attribute and (reference := attributes.get(attribute)):
            parsed_reference = urlsplit(reference)
            if not parsed_reference.scheme and not parsed_reference.netloc and parsed_reference.path:
                self.local_references.add(parsed_reference.path.lstrip("/"))


def main() -> None:
    html_path = ROOT / "index.html"
    html = html_path.read_text(encoding="utf-8")

    parser = SiteParser()
    parser.feed(html)

    required_sections = {"top", "about", "voices", "interview", "join"}
    missing_sections = sorted(required_sections - parser.ids)
    assert not missing_sections, f"缺少核心页面区块：{', '.join(missing_sections)}"

    required_references = {"styles.css", "app.js"}
    missing_references = sorted(required_references - parser.local_references)
    assert not missing_references, f"页面未引用：{', '.join(missing_references)}"

    missing_files = sorted(
        reference for reference in parser.local_references if not (ROOT / reference).is_file()
    )
    assert not missing_files, f"本地资源不存在：{', '.join(missing_files)}"

    assert 'lang="zh-CN"' in html, "页面语言应设置为 zh-CN"
    assert '<meta name="viewport"' in html, "缺少移动端 viewport 设置"
    assert html.count('class="department-card ') == 3, "三大职能部门应分别展示"
    assert all(name in html for name in ("宣传部", "乐训部", "常务部")), "职能部门内容不完整"
    assert "本周末9.12-13" not in html, "过期摆摊信息仍在页面中"
    assert 'quote-mark quote-mark--close' in html, "末页缺少闭引号"
    assert 'href="#interview">面试和排练</a>' in html, "首页缺少面试和排练按钮"
    assert 'class="button button--join" href="#join">加入咨询群</a>' in html, "首页缺少加入咨询群按钮"

    print(
        f"QA passed: {len(required_sections)} core sections and "
        f"{len(parser.local_references)} local resources verified"
    )


if __name__ == "__main__":
    main()
