# 中大东团招新网站

这是一个无需构建工具的静态网站，正式站点文件直接位于工程根目录。

## 本地运行

在工程目录执行：

```powershell
python -m http.server 4173
```

然后访问 `http://127.0.0.1:4173/`。

## 修改后检查

```powershell
python qa_test.py
```

检查会验证核心页面结构、样式与脚本引用，以及页面中所有本地图片是否存在。它只使用 Python 标准库，无需安装额外依赖。

## 目录说明

- `index.html`：页面内容与结构
- `styles.css`：页面样式和响应式布局
- `app.js`：导航、滚动和动效交互
- `assets/images/`：网页实际使用的图片
- `.well-known/` 与根目录验证文件：域名所有权验证
- `DESIGN_SYSTEM.md`：后续设计维护规范
- `qa_test.py`：提交或部署前的快速检查

