---
title: 全语法样本
author: md-studio QA
tags:
  - parity
  - typora
draft: true
---

# 全语法样本：CommonMark + GFM + Typora 扩展

> 用途：拖进预览包（或 Typora）肉眼比对。每节对应 `docs/parity/syntax-coverage.md` 的分组，
> 同一构造只写一次；最小化版本见 `all-syntax.min.md`（E2E 断言用）。

## 1. 标题

# 一级标题

## 二级标题

### 三级标题

#### 四级标题

##### 五级标题

###### 六级标题

## 带闭合序列的标题 ##

Setext 一级标题
================

Setext 二级标题
----------------

## 2. 段落与换行

普通段落。同一段落里的软换行
在 Typora 里渲染成一个空格，不产生新行（此口径待 Win11 真机确认，见矩阵 CB-3）。

行尾两个空格产生硬换行  
这是硬换行的第二行。

行尾反斜杠也产生硬换行\
这是反斜杠硬换行的第二行。

普通段落与下一段之间有空行。

### 2.1 转义与实体

转义：\*不是斜体\*、\`不是代码\`、\\ 是反斜杠本身。

实体：&amp; &lt; &gt; &quot; &copy; &#169; &#x1F600;

### 2.2 行内 HTML

按 <kbd>Ctrl</kbd> + <kbd>S</kbd> 保存，<mark>行内高亮</mark>，
<span style="color: #c00">带颜色的 span</span>，以及注释 <!-- 行内注释 --> 后的文字。

## 3. 强调与行内样式

**粗体**、*斜体*、***粗斜体***、~~删除线~~、`行内代码`。

==高亮==、H~2~O 下标、x^2^ 上标、行内公式 $E = mc^2$。

反引号代码里可以放 `**不解析**` 与 `` `反引号` ``。

## 4. 链接与图片

行内链接：[md-studio 仓库](https://example.com/md-studio '链接标题')。

引用式链接：[完整引用][full]、[折叠引用][]、[简短引用]。

[full]: https://example.com/full '完整引用标题'
[折叠引用]: https://example.com/collapsed
[简短引用]: https://example.com/short

自动链接：<https://example.com/auto>、<qa@example.com>。

自动链接字面量（GFM）：https://example.com/bare 与 qa@example.com。

行内图片：![示例图片](data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7 '图片标题')。

引用式图片：![引用式图片][img]

[img]: data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7

## 5. 列表

- 无序列表项一
- 无序列表项二
  - 嵌套列表项
    - 更深一层
- 无序列表项三

1. 有序列表项一
2. 有序列表项二
   1. 嵌套有序项
3. 有序列表项三

3. 从 3 开始的有序列表
4. 第二项

1) 右括号分隔符
2) 第二项

- [x] 已完成的任务
- [ ] 未完成的任务

- 紧凑列表 A
- 紧凑列表 B

- 宽松列表 A

- 宽松列表 B

## 6. 引用

> 单层引用。
>
> > 嵌套引用。
>
> - 引用里的列表
> - 第二项
>
> ```js
> // 引用里的代码块
> const quoted = true
> ```

## 7. 代码

```js
// 围栏代码块，带语言标记
const answer = 42
console.log(`答案是 ${answer}`)
```

```text
无语法高亮的纯文本围栏
```

~~~python
# 波浪号围栏
print("hello")
~~~

    // 缩进代码块（4 空格）
    const indented = true

行内代码：`const x = 1`、``包含 ` 反引号``、`<div>` 转义显示。

## 8. 表格

| 左对齐 | 居中 | 右对齐 |
| :----- | :--: | -----: |
| a      |  b   |      c |
| 竖线 \| 转义 | `code` | **粗体** |
| 行内公式 $x^2$ | [链接](#9-分隔线) | |

## 9. 分隔线

---

***

___

## 10. 数学公式

行内公式 $a^2 + b^2 = c^2$，求和 $\sum_{i=1}^{n} i$，希腊字母 $\alpha + \beta$。

块级公式：

$$
\int_{0}^{1} x^{2}\,\mathrm{d}x = \frac{1}{3}
$$

$$
\begin{aligned}
a &= b + c \\
d &= e + f
\end{aligned}
$$

## 11. 图表

```mermaid
graph TD
  A[开始] --> B{判断}
  B -->|是| C[结束]
  B -->|否| D[继续]
  D --> B
```

```mermaid
sequenceDiagram
  participant 用户
  participant 编辑器
  用户->>编辑器: 输入 Markdown
  编辑器-->>用户: 实时渲染
```

```mermaid
gantt
  title 里程碑
  dateFormat YYYY-MM-DD
  section Wave 0
  脚手架 :done, w0, 2026-11-01, 7d
  混合预览 :active, w1, after w0, 7d
```

```flow
st=>start: 开始
e=>end: 结束
op=>operation: 处理
st->op->e
```

```sequence
Title: 序列图
A->B: 请求
B-->A: 响应
```

## 12. HTML

<div class="html-block">
  <details open>
    <summary>折叠块（块级 HTML）</summary>
    <p>内容支持 <strong>粗体</strong>、<em>斜体</em>、<code>行内代码</code>。</p>
  </details>
</div>

<table>
  <thead>
    <tr><th>HTML 表格</th><th>第二列</th></tr>
  </thead>
  <tbody>
    <tr><td>1</td><td>2</td></tr>
  </tbody>
</table>

## 13. 目录与脚注

[TOC]

脚注引用[^note]，第二个脚注[^long]。

[^note]: 脚注定义：只渲染在文末，引用处显示上标。

[^long]: 多段脚注的第一段。
    
    多段脚注的第二段（缩进四个空格）。

## 14. Emoji

短代码：:smile: :+1: :warning: :rocket:

原生 Emoji：😀 👍 ⚠️ 🚀

## 15. 定义列表（非 Typora 语法，对照用）

术语
: 定义列表在 Typora 中不渲染为 `<dl>`，这里用于确认我们也不擅自扩展。

## 16. 结尾段落

全文结束。桥取回的 Markdown 应与原始文本一致，渲染不得污染文档。
