# 表格 / 脚注 / 链接边界

| 左对齐 | 居中 | 右对齐 |
| :--- | :---: | ---: |
| `a|b` | 转义 \| 竖线 | 尾空 |
| 1 | 2 | 3 |

正文引用 [^a]、[^b]、[^missing]，重复引用 [^a]。

[^a]: 脚注 A 内容。
[^b]: 脚注 B 第一行
    续行内容。

[^c]: 未被引用的脚注。

[完整][full]、[折叠][]、[简短] 与 ![图片][img]。

[full]: https://example.com/full "完整标题"
[折叠]: https://example.com/collapsed
[简短]: https://example.com/short
[img]: data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7

[TOC]

\[TOC\]
