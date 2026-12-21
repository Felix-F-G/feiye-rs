# 图表渲染

说明：本 fixture 用于 M0-4 的浏览器链路验收。光标落在文档开头，所以下面的图块是非活动块，
应当渲染成真 SVG（`data-md-state="ready"`），且 SVG 自带 `<style>`（颜色随图走，不依赖本页 CSS）。

```mermaid
flowchart LR
  A[开始] --> B{判断}
  B -->|是| C[结束]
```
