# HTML 沙箱样本（M0-23）

每段块级 HTML 只出一个 widget；闭合标签不许漏成正文；不进白名单的标签整块退回源码。
光标停在文末活动行，让上方所有块处于非活动态。

## details（多行块，到它自己的闭合标签结束）

<details>
<summary>点我展开</summary>

折叠段落一：块内有空行，仍属于同一个 details 块。

折叠段落二：闭合标签在最后一行。
</details>

## div（单行，闭合标签与它同行）

<div class="callout">单行 div，闭合标签与它同行。</div>

## table（多行块）

<table>
  <tr><th>列 A</th><th>列 B</th></tr>
  <tr><td>1</td><td>2</td></tr>
</table>

## video（不在白名单内：整块退回源码，v1 不扩白名单）

<video controls src="./missing.mp4" width="320"></video>

## 空行分隔的两段（各自成块，互不吞并）

<div class="first">第一段 div</div>

<div class="second">第二段 div</div>

## script 块（不执行，整块按源码显示）

<script>
document.body.dataset.injected = 'yes'
</script>

## 注释块（不占视觉高度）

<!-- note: 这一行不应出现在 innerText 里 -->

## 行内 HTML（段落内渲染，不整段变块 widget）

段落里 <kbd>Ctrl</kbd>+<kbd>B</kbd> 是快捷键，H<sup>2</sup>O 的 2 是上标。内联注释<!-- inline: 夹在句中 -->两端文本与光标位置都不受影响。

光标停在这一行
