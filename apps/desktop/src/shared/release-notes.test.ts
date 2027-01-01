/**
 * M1-188 数据源单测（spec v3 §2.7／§6 A8、A11）。
 *
 * 钉的是「只显示当前版本」的机制，不是文案纪律：键必须**全等**才命中，
 * 未命中返回 null 且不回落上一版本；null 与 [] 语义分开、数据层不归一；
 * 历史是同一张表的派生读（过滤当前键），顺序由数据层给死（数值倒序）。
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { compareVersionDesc, historyFor, notesFor, RELEASE_NOTES } from './release-notes'

describe('release-notes（M1-188 数据源）', () => {
  it('单表：当前版本 2.1.3 与历史 2.1.2／2.1.1／2.1.0／2.0.11／2.0.10／2.0.9／2.0.8／2.0.7／2.0.6／2.0.5／2.0.4／2.0.3／2.0.2／2.0.1／2.0.0／2.0.0-beta.2／2.0.0-beta.1／2.0.0-alpha.1／2.0.0-alpha.0／1.12.2／1.12.1／1.12.0／1.11.0／1.10.2／1.10.1／1.10.0／1.9.2／1.9.1／1.9.0／1.8.0／1.7.1／1.7.0／1.6.1／1.6.0／1.5.4／1.5.3／1.5.2／1.5.1／1.5.0／1.4.3／1.4.2／1.4.1／1.4.0／1.3.2／1.3.1／1.3.0／1.2.0／1.1.0／1.0.1／1.0.0／0.32.1／0.31.0／0.30.0／0.29.0／0.28.0／0.25.0 同住一张表', () => {
    expect(Object.keys(RELEASE_NOTES)).toEqual([
      '2.1.3',
      '2.1.2',
      '2.1.1',
      '2.1.0',
      '2.0.11',
      '2.0.10',
      '2.0.9',
      '2.0.8',
      '2.0.7',
      '2.0.6',
      '2.0.5',
      '2.0.4',
      '2.0.3',
      '2.0.2',
      '2.0.1',
      '2.0.0',
      '2.0.0-beta.2',
      '2.0.0-beta.1',
      '2.0.0-alpha.1',
      '2.0.0-alpha.0',
      '1.12.2',
      '1.12.1',
      '1.12.0',
      '1.11.0',
      '1.10.2',
      '1.10.1',
      '1.10.0',
      '1.9.2',
      '1.9.1',
      '1.9.0',
      '1.8.0',
      '1.7.1',
      '1.7.0',
      '1.6.1',
      '1.6.0',
      '1.5.4',
      '1.5.3',
      '1.5.2',
      '1.5.1',
      '1.5.0',
      '1.4.3',
      '1.4.2',
      '1.4.1',
      '1.4.0',
      '1.3.2',
      '1.3.1',
      '1.3.0',
      '1.2.0',
      '1.1.0',
      '1.0.1',
      '1.0.0',
      '0.32.1',
      '0.31.0',
      '0.30.0',
      '0.29.0',
      '0.28.0',
      '0.25.0',
    ])
    // 2.1.3 三条（2027-01-01）：R7-5 诊断探针（r7-5-jump 到 renderer.log 与 main.log，不记全文/平时零日志）+ 回归 + 已知缺口如实列
    // （当前条不出现任何历史版本号字面；缺口条与全部历史条不同字面且不包含任何历史条：「轮询后续再议」+「Windows 暂未签名」+「mac 暂未公证」vs
    //  2.1.2「轮询尚未接入」/2.1.1「轮询待定」/2.1.0「轮询待办」/2.0.11「轮询待做」/2.0.10「notify 文件监听（轮询未做）」/2.0.9「文件监听 notify（轮询未做）」/2.0.8「notify（轮询未做）」/「Windows 未签名」「Windows 未签发」「mac 未公证」「macOS 未公证」）
    expect(RELEASE_NOTES['2.1.3']).toEqual([
      'R7-5 诊断探针：正文逐字删除后若 scrollTop 跳 ≥4px/折行数变化/跨行合并，记 `r7-5-jump` 到 renderer.log 与 main.log（不记全文，只带光标附近 ≤32 字片段＋行号/行高/折行/块类型/Δ）；平时零日志、不挡编辑',
      '回归表格内选区字体与字体下拉、双栏宽度与拖拽、护眼模式、macOS 风格外观',
      '已知缺口：复制图片（置灰）、文件监听 notify（轮询后续再议）、Windows 暂未签名、mac 暂未公证',
    ])
    // 2.1.2 三条（2027-01-01）随 2.1.3 升版降为历史组第一、原字面一字不动：表格内选区字体（格内 textarea 包行内字体 span、Enter/点格外收尾写回格）+ 回归 + 已知缺口如实列
    // （当前条不出现任何历史版本号字面；缺口条与全部历史条不同字面且不包含任何历史条：「文件监听 notify（轮询尚未接入）」+「Windows 未签发」vs
    //  2.1.1「轮询待定」/2.1.0「轮询待办」/2.0.11「轮询待做」/2.0.10「notify 文件监听（轮询未做）」/2.0.9「文件监听 notify（轮询未做）」/2.0.8「notify（轮询未做）」及「Windows 未签名」）
    expect(RELEASE_NOTES['2.1.2']).toEqual([
      '表格内选区字体：表格格内编辑面选中文字 → 设置「正文字体」/右键「格式 → 字体」只作用于格内选中文字（格内 textarea 包行内字体 span、Enter/点格外收尾写回格），其余格/正文/整篇设置不变；格内无选区时改字体走整篇；表格档右键「格式 → 字体」也可用',
      '回归：字体下拉、正文选区字体、双栏宽度与拖拽、护眼模式、macOS 风格外观',
      '已知缺口：复制图片（置灰）、文件监听 notify（轮询尚未接入）、Windows 未签发、macOS 未公证',
    ])
    // 2.1.1 五条（2026-12-31）随 2.1.2 升版降为历史组第二、原字面一字不动：字体下拉改 select + 选中文字改正文字体（行内字体 span）+ 双栏宽度平分/分隔条可拖/侧栏联动 + 回归护眼/mac 风格 + 已知缺口如实列
    // （当前条不出现任何历史版本号字面；缺口条与全部历史条不同字面且不包含任何历史条：「文件监听 notify（轮询待定）」+「mac 未公证」vs 2.1.0「文件监听 notify（轮询待办）」/
    //  2.0.11「文件监听 notify（轮询待做）」/2.0.10「notify 文件监听（轮询未做）」/2.0.9「文件监听 notify（轮询未做）」/2.0.8「notify（轮询未做）」）
    expect(RELEASE_NOTES['2.1.1']).toEqual([
      '字体下拉改为 select（预设 + 自定义…）——修复设置一个字体后再次打开下拉只显示当前项、无法选别的',
      '选中文字后改「正文字体」只作用于选中文字（行内字体 span），无选区时整篇生效；右键「格式 → 字体」预设/自定义… 同入口',
      '双栏宽度：左右按「侧栏之外的剩余宽度」平分（默认 50/50），中间分隔条可拖、双击回平分、方向键微调；隐藏/显示左侧边栏时两栏自动联动',
      '回归护眼模式与 macOS 风格外观，均正常',
      '已知缺口：复制图片（置灰）、文件监听 notify（轮询待定）、Windows 未签名、mac 未公证',
    ])
    // 2.1.0 六条（2026-12-31）随 2.1.1 升版降为历史组第三、原字面一字不动：护眼模式 + 字体设置 + macOS 风格外观 + 双栏对比（第一版）+ 2.0.12 表格格内逐字删除修/R7-5 正文逐字删除 e2e 护栏 + 已知缺口如实列
    // （缺口条与全部历史条不同字面且不包含任何历史条：「文件监听 notify（轮询待办）」vs 2.0.11「文件监听 notify（轮询待做）」/
    //  2.0.10「notify 文件监听（轮询未做）」/2.0.9「文件监听 notify（轮询未做）」/2.0.8「notify（轮询未做）」/2.0.6「…打印/PDF（待做）、文件监听 notify（轮询待做）…」）
    expect(RELEASE_NOTES['2.1.0']).toEqual([
      '护眼模式：设置开关，暖纸配色（亮/暗各一套），导出 HTML/PDF 仍按亮暗',
      '字体设置：正文字体、代码字体与字号，Windows/macOS 字体栈 + 自定义，即时生效、重启记住、导出同步',
      'macOS 风格外观：设置「外观」新增「mac 风格」（浅灰侧栏 + 白内容面 + 细边 + 小圆角），mac 平台默认、Windows 可选，与平铺风/卡片风并存',
      '双栏对比（第一版）：右键标签「在右侧打开（双栏）」，右侧出现第二编辑器/文档（独立编辑、独立滚动），右栏标题头 × 关闭退出双栏；不做 diff 高亮/合并',
      '另含表格格内逐字删除修复（auto-grow 不再 height:auto 瞬塌）与正文逐字删除 e2e 护栏',
      '已知缺口：复制图片（置灰）、文件监听 notify（轮询待办）、Windows 未签名、macOS 未公证',
    ])
    // 2.0.11 两条（2026-12-30）随 2.1.0 升版降为历史组第四、原字面一字不动：逐字删除时页面跳动修复（格内编辑面 auto-grow input 路径只增不缩）+ 已知缺口如实列
    // （缺口条与全部历史条不同字面且不包含任何历史条：「文件监听 notify（轮询待做）」vs 2.0.10「notify 文件监听（轮询未做）」、
    //  2.0.9「文件监听 notify（轮询未做）」、2.0.8「notify（轮询未做）」、2.0.6「…打印/PDF（待做）、文件监听 notify（轮询待做）…」）
    expect(RELEASE_NOTES['2.0.11']).toEqual([
      '本版修复逐字删除时页面跳动——表格格内编辑面原 auto-grow 在删除时逐字收缩高度 → 行高/表格高度变 → CM6 高度图/锚点滚动补偿逐字把 scrollTop 往上带 → 每删一字视图往上跳一行直到屏顶；改为 input 路径只增不缩（删除不缩高度），进入编辑/重进仍按内容重算；多行编辑可见性保留',
      '已知缺口：复制图片（置灰）、文件监听 notify（轮询待做）、Windows 未签名、macOS 未公证',
    ])
    // 2.0.10 三条（2026-12-30）随 2.0.11 升版降为历史组第五、原字面一字不动：macOS Tauri 标签条与红黄绿灯重叠修复（.tabs 加 tabs--mac-tauri 左内衬 80px）
    // + 表格多行/折行文字进入编辑态折叠隐藏修复（编辑面 auto-grow）+ 已知缺口如实列
    // （缺口条与 2.0.9 字面不同：「notify 文件监听（轮询未做）」vs 2.0.9「文件监听 notify（轮询未做）」，避免 about-release 历史文案子串误判）
    expect(RELEASE_NOTES['2.0.10']).toEqual([
      '本版修复 macOS Tauri 标签条与窗口三按钮（红黄绿灯）重叠——Tauri mac 不渲染 `.app__bar`（标题行），标签条从 x=0 起排压到 hiddenInset 灯组上；Tauri mac 给 `.tabs` 加 `tabs--mac-tauri` 左内衬 80px（与 m1-306 `.app__bar` 灯组位同源），标签让到灯组右边、左侧空区仍可拖窗；Windows/浏览器不命中',
      '本版修复表格内多行/折行文字进入编辑态后被折叠隐藏——编辑面 textarea 原 `height:100%` 在 td 高度 auto 下塌成单行（rows=1 + overflow hidden）；改随内容自适应高度（auto-grow，挂载/输入/Shift+Enter 重算），多行文本编辑时看得全；Windows 与 macOS 都修',
      '已知缺口：复制图片（置灰）、notify 文件监听（轮询未做）、Windows 未签名、macOS 未公证',
    ])
    // 2.0.9 两条（2026-12-30）随 2.0.10 升版降为历史组第六、原字面一字不动：打印/PDF 中图片不显示修复（视口内透明层 + loading=eager + 等图片/字体就绪再 print）+ 已知缺口如实列
    // （缺口条与 2.0.8 字面不同：「文件监听 notify（轮询未做）」vs 2.0.8「notify（轮询未做）」，避免 about-release 历史文案子串误判）
    expect(RELEASE_NOTES['2.0.9']).toEqual([
      '本版修复打印/PDF 中图片不显示——导出 HTML 的 img 带 loading=lazy，打印用隐藏 iframe 原在视口外（left:-10000px）导致懒加载图片不触发；改为视口内透明层 + 打印前全部 loading=eager + 等图片/字体就绪再 print；本地图与远程图进 PDF',
      '已知缺口：复制图片（置灰）、文件监听 notify（轮询未做）、Windows 未签名、macOS 未公证',
    ])
    // 2.0.8 三条（2026-12-30）随 2.0.9 升版降为历史组第七、原字面一字不动：标签重命名（双击/F2/右键就地输入，走 workspace.rename）+ 打印/PDF（Tauri 隐藏 iframe 打印版 HTML → 系统打印对话框）+ 已知缺口如实列
    // （缺口条与 2.0.7 字面不同：去掉「打印/PDF（待做）」、改「notify（轮询未做）」vs 2.0.7「文件监听 notify（轮询未做）」，避免 about-release 历史文案子串误判）
    expect(RELEASE_NOTES['2.0.8']).toEqual([
      '标签重命名：双击标签名、标签聚焦后按 F2、或右键标签「重命名」→ 就地输入（选中主干、扩展名保留）；Enter/失焦提交、Esc 取消；走 workspace.rename，成功标签与文件树同步、tab id 不动、状态栏「已重命名为…」；失败留输入框并报错；未保存新文档提示先保存、菜单项置灰',
      '打印/PDF（Tauri）：菜单/工具栏「导出 PDF…」（Ctrl+Shift+P）→ 隐藏 iframe 打印版 HTML → 系统打印对话框（可直接打印，或选 Microsoft Print to PDF / 存储为 PDF 另存；Electron 仍直存 .pdf）',
      '已知缺口：复制图片（置灰）、notify（轮询未做）、Windows 未签名、macOS 未公证',
    ])
    // 2.0.7 四条（2026-12-29）随 2.0.8 升版降为历史组第八、原字面一字不动：纯文本录入跳动修复（scrollbar-gutter: stable 常驻滚动条槽位）+ 安装器图标改扉页图标 + 安装完成页不勾选桌面快捷方式不再建桌面入口 + 已知缺口如实列
    // （缺口条与 2.0.6 字面不同：「文件监听 notify（轮询未做）」vs 2.0.6「文件监听 notify（轮询待做）」，避免 about-release 历史文案子串误判）
    expect(RELEASE_NOTES['2.0.7']).toEqual([
      '本版修复纯文本录入时界面跳动——按回车/退格让内容跨过一屏时，平台滚动条出现/消失占掉正文宽度导致全文重新折行跳几行；`.cm-scroller`/`.app__body` 钉 `scrollbar-gutter: stable` 常驻滚动条槽位',
      '安装器：安装包与卸载器图标改为扉页图标（Feiye/扉页 icon.ico）',
      '修复安装完成页不勾选「桌面创建快捷方式」仍创建桌面快捷方式（hooks 不再无条件建桌面入口）',
      '已知缺口：复制图片（置灰）、打印/PDF（待做）、文件监听 notify（轮询未做）、Windows 未签名、macOS 未公证',
    ])
    // 2.0.6 两条（2026-12-29）随 2.0.7 升版降为历史组第九、原字面一字不动：右键菜单在格编辑面打开时不写回退出（data-cell-edit-keep）；根菜单限高可滚 + 子菜单 fixed 定位
    // （缺口条与 2.0.5 字面不同：「文件监听 notify（轮询待做）」vs 2.0.5「文件监听 notify 轮询」，避免 about-release 历史文案子串误判）
    expect(RELEASE_NOTES['2.0.6']).toEqual([
      '本版修复右键菜单在格编辑面打开时把格编辑态写回退出的问题（菜单根补 `data-cell-edit-keep` 标记，与命令栏格式面板同款）——右键「格式」只作用于格内选中文字，不再整格/下一行',
      '根菜单限高可滚、子菜单改 fixed 定位（贴右翻左、贴底下收）——文档底部右键菜单不再超出视口遮挡、一级/二级菜单都可滚动；已知缺口：复制图片（置灰）、打印/PDF（待做）、文件监听 notify（轮询待做）、Windows 未签名、macOS 未公证',
    ])
    // 2.0.5 两条（2026-12-29）随 2.0.6 升版降为历史组第十、原字面一字不动：表格内右键「格式」两处错位修复（源码行→渲染行换算；仅表格档路由格编辑面）+ 已知缺口如实列
    // （缺口条与 2.0.4 差一个词「打印/PDF（待做）」vs 2.0.4「打印/PDF（下一版）」，避免 about-release 历史文案子串误判）
    expect(RELEASE_NOTES['2.0.5']).toEqual([
      '本版修复表格内右键「格式」两处错位——表格档自动进格内编辑时源码行→渲染行换算（不再加到下一行单元格）；只有右键命中表格档才路由格编辑面（正文选中不再误打到残留格编辑面、不再漏出 markdown 源码）',
      '已知缺口：复制图片（置灰）、打印/PDF（待做）、文件监听 notify 轮询、Windows 未签名、macOS 未公证',
    ])
    // 2.0.4 两条（2026-12-29）随 2.0.5 升版降为历史组第十一、原字面一字不动：表格档格式命令自动进入该格编辑态并作用到格内文字 + 已知缺口如实列
    expect(RELEASE_NOTES['2.0.4']).toEqual([
      '本版修复表格内右键「格式」不生效——表格档（未进格内编辑）点格式命令时自动进入该格编辑态并作用到格内文字（加粗、上标、下标、高亮等；Ctrl+B 同执行面）',
      '已知缺口：复制图片（置灰）、打印/PDF（下一版）、文件监听 notify 轮询、Windows 未签名、macOS 未公证',
    ])
    // 2.0.3 两条（2026-12-28）随 2.0.4 升版降为历史组第十二、原字面一字不动：右键「格式」子菜单补齐 11 条 + 表格右键档也带「格式」子菜单 + 已知缺口如实列
    expect(RELEASE_NOTES['2.0.3']).toEqual([
      '2.0.3：修复右键「格式」子菜单——补齐为 11 条（加粗、斜体、删除线、行内代码、下划线、高亮、上标、下标、清除格式、选中当前格式文本、注释，对齐命令栏格式面板）；表格右键档也带「格式」子菜单（表格手术九项保留在后）',
      '已知缺口：复制图片（置灰）、打印与 PDF（下一版）、文件监听 notify 轮询、Windows 未签名、macOS 未公证',
    ])
    // 2.0.2 两条（2026-12-28）随 2.0.3 升版降为历史组第十三、原字面一字不动：修 Tauri 自绘右键菜单子菜单被父容器裁切 + 菜单点击后焦点回编辑器 + 已知缺口如实列
    expect(RELEASE_NOTES['2.0.2']).toEqual([
      '2.0.2：修复 Tauri 自绘右键菜单的子菜单被父容器裁切（格式、段落、插入二级菜单可弹出），菜单点击后焦点回到编辑器（表格手术 Ctrl+Z 可撤销）',
      '已知缺口：复制图片（置灰）、打印与 PDF（下一版）、文件监听 notify 轮询；Windows 未签名、macOS 未公证',
    ])
    // 2.0.1 两条（R7-1，2026-12-28）随 2.0.2 升版降为历史组第十四、原字面一字不动：Tauri 渲染层自绘右键菜单（A 方案，复用 TS 菜单模型）+ 已知缺口如实列
    expect(RELEASE_NOTES['2.0.1']).toEqual([
      '2.0.1：Tauri 渲染层自绘右键菜单（A 方案，复用 TS 菜单模型）——格式、段落、插入子菜单，表格手术，链接与图片动作，复制为 Markdown/HTML 等',
      '已知缺口：打印与 PDF（R1-4，下一版）、复制图片（Tauri 仍置灰）、文件监听 notify 轮询；Windows 未签名、macOS 未公证',
    ])
    // 2.0.0 两条（M4 收口，2026-12-28）随 2.0.1 升版降为历史组第十五、原字面一字不动：2.0.0 正式版——Tauri 2 真壳重构完成 + 已知缺口如实列
    expect(RELEASE_NOTES['2.0.0']).toEqual([
      '2.0.0 正式版：Tauri 2 真壳重构完成——Windows 与 macOS 安装包（NSIS 自定义模板、Programs\\Feiye 安装目录、uninstall-HEHYMD.exe），导出 HTML 本地图内联，全局搜索、文件监听、md-asset 本地图与远程图代取，表格格内编辑，状态栏「扉页」，macOS ad-hoc 签名',
      '已知缺口：PDF 导出与打印（R1-4 延后 2.0.1）、右键菜单弹层与复制图片、文件监听 notify 轮询；Windows 未签名、macOS 未公证',
    ])
    // 2.0.0-beta.2 两条（R4-3/R4-4，2026-12-24）随 2.0.0 升版降为历史组第十六、原字面一字不动：M4 主机迁移内部 beta——只写已落项事实
    // （51 条 Tauri 命令：settings/journal/首帧 boot、workspace 9、附件/assets、search/远程图/md-asset/
    // 监听、关窗/菜单/诊断/启动/剪贴板）；已知缺口如实列；不对外发布。
    expect(RELEASE_NOTES['2.0.0-beta.2']).toEqual([
      'M4 主机迁移内部 beta：设置与崩溃恢复日志、首帧启动快照、工作区文件树、附件与图片白名单、全局搜索、远程图代取、md-asset 本地图协议、外部改动监听、关窗确认、应用菜单、诊断、启动计时与剪贴板接入 Tauri 真壳，不对外发布',
      '已知缺口：右键菜单弹层与复制图片、远程图片部分、文件监听（notify）、PDF 导出与打印仍未接或未验；macOS 留正式版验证',
    ])
    // 2.0.0-beta.1 两条（R3-10，2026-12-22）随 2.0.0-beta.2 升版降为历史组第十七、原字面一字不动：M3 编辑器/UI 对齐内部 beta——只写已落项事实
    // （Tauri 真壳外壳/原生菜单/单实例、导出 HTML 原生另存为、大纲与文内锚点接 Rust 核心）；
    // 图片/远程图/附件/搜索/PDF 仍待 M4；不对外发布；不写未实现的功能说明。
    expect(RELEASE_NOTES['2.0.0-beta.1']).toEqual([
      'M3 编辑器/UI 对齐内部 beta：Tauri 真壳窗口外壳、原生菜单与单实例，导出 HTML 改为原生另存为，大纲与文内锚点接入 Rust 核心，不对外发布',
      '图片、远程图片、附件、全局搜索与 PDF 导出仍待 M4 迁移，本版未包含',
    ])
    // 2.0.0-alpha.1 一条（R2-6，2026-12-22）随 2.0.0-beta.1 升版降为历史组第十八、原字面一字不动：
    // 只写事实——Rust 核心迁移内部基线，md-core/export oracle 34/34 对齐、功能尚未切到前端生产、不对外发布。
    expect(RELEASE_NOTES['2.0.0-alpha.1']).toEqual([
      'Rust 核心迁移内部基线：md-core/export oracle 34/34 对齐，功能尚未切到前端生产，不对外发布',
    ])
    // 2.0.0-alpha.0 一条随 alpha.1 升版降为历史组第十九、原字面一字不动（2026-12-21 内部基线）。
    expect(RELEASE_NOTES['2.0.0-alpha.0']).toEqual([
      'Rust 重构内部基线：工程骨架已建，功能尚在迁移，不对外发布',
    ])
    // 1.12.2 三条（内容源＝Chief 2026-12-09 北京令 #W768，逐字照抄、不改字不加句不合并、顺序不动）：
    // ①格内点命令栏「格式」不退格态、七条行内命令作用在选中的字上 ②光标不出格、正文不被改到
    // ③面板按格内口径置灰（与右键菜单同源）。
    expect(RELEASE_NOTES['1.12.2']).toEqual([
      '表格格子里选中文字后点命令栏的「格式」，不再退出格子编辑，加粗、斜体、删除线、下划线、行内代码、清除格式和链接直接作用在选中的那几个字上，快捷键与正文一致',
      '在格子里用命令栏的格式命令，光标不再跳出表格，表格外面的正文也不会被改到',
      '命令栏「格式」面板在格子里打开时，段落、图片、表格、代码块、注释这些格内容不下的项显示为灰色、点不动，与格内右键菜单同一口径',
    ])
    // 1.12.1 三条随 1.12.2 升版降为历史组第一、原字面一字未动（内容源＝Chief 2026-12-09 北京令 #W760，逐字照抄、不改字不加句不合并）：
    // ①格内行内格式七条与正文同键 ②无默认键的四条走格内右键 ③点菜单不再改正文、不抢光标。
    expect(RELEASE_NOTES['1.12.1']).toEqual([
      '表格格子里选中文字可以加粗、斜体、删除线、下划线、行内代码、清除格式和链接，快捷键与正文一致',
      '格子里没有默认快捷键的高亮、上标、下标、行内公式，在格内右键菜单里同样可用',
      '在格子里点菜单里的格式命令不再改到表格外面的正文，也不再把光标抢出格子',
    ])
    // 1.12.0 三条随 1.12.1 升版降为历史组第二、原字面一字未动（内容源＝Chief 2026-12-09 北京令 #W748 前置令，逐字照抄、不改字不加句不合并）：
    // ①Windows 键位与 Typora 对齐 ②三处编辑手感纠正 ③mac 标题收成一行并把按钮收进菜单；Windows 观感本身没有变化。
    expect(RELEASE_NOTES['1.12.0']).toEqual([
      'Windows 上的快捷键与 Typora 对齐：F8 专注模式、F9 打字机模式、Ctrl+Shift+L 侧栏开关、Ctrl+Shift+T 切换亮暗主题、Ctrl+\\ 清除格式',
      '列表与引用块里按标题不再把前面的符号顶掉，加粗里按 Ctrl+I 变成粗斜体而不是只剩斜体，删除线里嵌的下标能正常显示',
      'macOS 上标题只占一行、文件名只出现一次，原来标题下面那排按钮全部收进菜单，设置可用 ⌘, 打开；Windows 观感没有任何变化',
    ])
    // 1.11.0 两条随 1.12.1 升版降为历史组第三、原字面一字未动（内容源＝Chief 2026-12-08 北京令 #W704，逐字照抄、不改字不加句不合并）：
    expect(RELEASE_NOTES['1.11.0']).toEqual([
      'macOS 版外观照 mac 习惯重做：工具条与标签条各自成一条、描边更细、圆角更小、侧栏去掉白卡',
      'macOS 版给窗口左上角红绿灯留出位置，按住工具条空白处可以拖动窗口',
    ])
    // 1.10.2 一条随 1.12.1 升版降为历史组第四、原字面一字未动（内容源＝Chief 2026-12-07 北京升号令 #W665，逐字照抄、不改字不加句）：
    // mac 首版不跟 Windows 同号，1.10.2 只表达「新增 macOS 版」这一件事。
    expect(RELEASE_NOTES['1.10.2']).toEqual([
      '新增 macOS 版：键位照 Typora 官方表、菜单走 mac 习惯，双击 .md 直接打开',
    ])
    // 1.10.1 一条随 1.10.2 升版降为历史组第一、原字面一字未动（内容源＝Chief 2026-12-07 北京升号令 #W644，
    // 按房规写成一句，Host 拟稿、回执报核）：
    // 只写用户看得见的那件事——m1-293 引用块内列表缩进与行首标记命令落在 `>` 之后。
    // 内部 seam 整理用户感知不到，按 M1-203／M1-188 纪律不进关于页。
    expect(RELEASE_NOTES['1.10.1']).toEqual([
      '引用块里的列表现在也能按 Tab／Shift+Tab 缩进和退回；「格式 ▾」里的无序、有序、任务列表与标题命令在引用块内把标记加在 > 之后、再点一次能去掉',
    ])
    // 1.10.0 一条随 1.10.1 升版降为历史组第一、原字面一字未动（逐字源＝Chief 2026-12-06 北京升号令，逐字照抄）：
    // 只写用户看得见的那一处——m1-292「打开方式」列表里的程序名。
    // 另两票用户感知不到，按 M1-203／M1-188 纪律不进关于页：
    // m1-174 是内部整理（ADR-0023 自认不承诺净 W 降）、m1-235 是防御性收口（真机从未复现）。
    // 断言跟着收紧，防日后有人把它们当「新功能」写进说明。
    expect(RELEASE_NOTES['1.10.0']).toEqual([
      '在资源管理器里右键点 Markdown 文件、选「打开方式」时，列表里的本程序显示「扉页」，装完立刻生效，不用重启电脑',
    ])
    // 1.9.2 两条随 1.10.0 升版降为历史组第一、原字面一字未动（逐字源＝Chief 2026-12-06 北京升号令 #W614，逐字照抄、顺序不改）：
    // ①产品改名「扉页」（m1-291）②安装包与安装目录改拼音 Feiye、已装旧版可原地升级。
    expect(RELEASE_NOTES['1.9.2']).toEqual([
      '软件改名为「扉页」：窗口标题、开始菜单、桌面快捷方式、关于页、卸载列表都显示新名字',
      '安装包文件名与安装目录改用拼音 Feiye，已装旧版可原地升级，设置和最近打开都不受影响',
    ])
    // 1.9.1 两条随 1.9.2 升版降为历史组第一、原字面一字未动（逐字源＝Chief 2026-12-06 北京升号令 #W598，逐字照抄、顺序不改）：
    // ①切 tab 丢末尾行（m1-290／9d1d0460）②点表格靠下行走查（m1-266／c3aeb19c）。
    // 条尾「待真机验收」四字按 1.9.2 scope §要改 #7 删掉：1.9.1 两格真机已判「对」
    // （锋哥 2026-12-06 北京 16:18），真机验过还写「待验」是假话；断言跟着收紧，防它被写回去。
    expect(RELEASE_NOTES['1.9.1']).toEqual([
      '表格里打完字切到别的标签页再切回来，最后一行文字不再丢',
      '点表格靠下的行，视图不再往下跳',
    ])
    // 1.9.0 四条随 1.9.1／1.9.2 升版降为历史组第二，原字面一字未动（逐字源＝Chief 2026-12-06 北京升号令 #W588：
    // 一条一件事、不改写不合并、不写票号与像素值）：
    expect(RELEASE_NOTES['1.9.0']).toEqual([
      '新增「粘贴为纯文本」Ctrl+Shift+V：按下去粘进来的是原文，不会被转成 Markdown 格式（右键菜单里也有这一项）',
      '新增「注释」：命令栏「格式 ▾」里点一下，选中的文字变成注释，再点一下去掉；导出 HTML 时注释不显示',
      '新增「上标」「下标」：命令栏「格式 ▾」里点，选中文字变上标或下标，导出的 HTML 里也是真的上标下标',
      '「正文」键 Ctrl+0 对缩进内容也生效：光标停在列表、引用块里的标题上按一次，这一行当场变正文',
    ])
    // 1.8.0 三条随 1.9.0／1.9.1／1.9.2 升版降为历史组第三，原字面一字未动（逐字源＝Chief 2026-12-05 北京升号令 #W551：
    // 第①条按同日 23:52 #W552 去内部机制词，只留可见行为）：
    // 只写已进产品且机读验过的行为，条尾不加「待真机验收」（1.6.1 起的老规矩）。
    expect(RELEASE_NOTES['1.8.0']).toEqual([
      '「正文」键改回 Typora 原键 Ctrl+0：光标在标题行上按一次，标题当场变正文',
      '新增「下划线」Ctrl+U：选中文字按下去变下划线（Markdown 无下划线语法，源码里是 <u>文字</u>，与 Typora 同款）',
      '新增「选中当前格式文本」Ctrl+E：光标停在加粗／斜体／高亮等格式文本上按一次，整段该格式文本被选中；「高亮」不再占 Ctrl+E，命令栏与右键仍可点',
    ])
    // 1.7.1 两条随 1.8.0 升版降为历史组第一，原字面一字不动（逐字源＝锋哥 2026-12-05 北京回填与「做」的答复）：
    // 只写已进产品且机读验过的行为，条尾不加「待真机验收」（1.6.1 起的老规矩）。
    expect(RELEASE_NOTES['1.7.1']).toEqual([
      '表格格子里按 Shift+Enter 就在格内换行，提交后这一格真分两行，导出的 HTML 里也是换行',
      '正文键与几条带 Shift 的符号键改成按物理键位识别，不再依赖按键的字符名',
    ])
    // 1.7.0 六条随 1.8.0 升版降为历史组第二，原字面一字不动（逐字源＝Chief 2026-12-05 北京升号令：1.7 新增入口与键位）：
    expect(RELEASE_NOTES['1.7.0']).toEqual([
      '命令栏按格式、段落、插入分成三组，常用的格式与插入动作直接在栏上点，不用先打开格式面板',
      '命令栏上新添一颗「查找替换」，点开就是替换档，替换格和两个替换按钮都在',
      '状态栏右侧可以打开效率指南，按分组列出常用命令和它们的快捷键',
      '命令栏最右的设置按钮换成了齿轮图形',
      '补齐一批快捷键：高亮、清除格式、正文、插入图片、代码块、删除线、任务列表、表格、公式块',
      '代码块快捷键不再被删除整行占掉，标题改成正文后标题那一档样式立刻消失',
    ])
    // 1.6.1 三条随 1.8.0 升版降为历史组第三，原字面一字不动（逐字源＝Chief 2026-12-03 #W460 升号令）。
    expect(RELEASE_NOTES['1.6.1']).toEqual([
      '菜单开着时触发关窗，遮罩与问话框压在菜单上面，不再被菜单盖住',
      '侧栏、文件树与设置面板的滚动条统一成细圆条',
      '菜单与设置面板贴住上一条栏的缝一样宽，面板宽窄、小标题与浮层圆角不再各有一套',
    ])
    expect(RELEASE_NOTES['1.6.0']).toEqual([
      '设置里新增「运行自检」：点一下检查主线程、界面切换、输入接收三项，各出红绿并生成一行可复制的读数，待真机验收',
      '代码块里点右键，菜单不再出现「复制为 Markdown」「复制为 HTML」和子菜单，只留跟代码有关的那几项，待真机验收',
      '文件夹太大被截断时，文件树上方常驻一行「树已截断」，重新扫描之后还在，待真机验收',
      '大文档打字时只重算光标附近的区块，不再整篇重算，跟不跟手待真机验收',
    ])
    // 1.5.4 两条随 1.6.0 升版降为历史组第一，原字面一字未动（逐字源＝Chief 2026-12-03 升号令）：
    // 表格切回渲染后恢复成表格／格内打字切到别的行不丢字，两条都待真机验收。
    expect(RELEASE_NOTES['1.5.4']).toEqual([
      '表格切回渲染模式后恢复成表格，待真机验收',
      '表格格内打字、切换到别的行不再丢字，待真机验收',
    ])
    // 1.5.3 三条随 1.5.4 升版降为历史组第一，原字面一字未动（逐字源＝Chief 2026-12-02 #W387 令）：
    // 换了一套修法待真机点过才算／切回渲染后表格仍显示成源码一并修／万一还卡则记日志回传。
    expect(RELEASE_NOTES['1.5.3']).toEqual([
      '表格在的时候按 Ctrl+/ 切源码模式，本版换了一套修法，有没有修好要你真机点过才算',
      '切回渲染模式后表格还显示成源码，本版一并修了，同样待真机确认',
      '万一还卡，本版会把切换过程记进日志，按验收清单把 main.log 和 renderer.log 发回来即可',
    ])
    // 1.5.2 两条随 1.5.3 升版降为历史组第二，原字面一字未动（逐字源＝Chief 2026-12-02 定稿）：
    // 跳页（m1-266，真机判「对」）＋切源码模式卡死（m1-267：原承诺「不再卡死」真机判「不对」，
    // 按事实改为「仍会卡住，本版没修好」——关于页不许写没兑现的承诺）。
    expect(RELEASE_NOTES['1.5.2']).toEqual([
      '点进表格靠下的格子，页面不再往下跳，就停在那一格',
      '表格在的时候按 Ctrl+/ 切源码模式仍会卡住，本版没修好',
    ])
    // 1.5.1 三条随 1.5.2 升版降为历史组第一，原字面一字未动（逐字源＝Chief 2026-12-01T11:47Z 群令升号令，逐字照抄）。
    expect(RELEASE_NOTES['1.5.1']?.length).toBe(3)
    // 1.5.0 七条随 1.5.1 升版降为历史组第一，原字面一字未动（逐字源＝`docs/design/1.5.0-release-notes.md`，Chief 2026-12-01 令定稿 D-151）。
    expect(RELEASE_NOTES['1.5.0']?.length).toBe(7)
    // 1.4.3 五条随 1.5.1 升版降为历史组第二，原字面一字未动（逐字源＝`docs/design/1.4.3-release-notes.md`，Chief 2026-11-30 令 #W288）。
    expect(RELEASE_NOTES['1.4.3']?.length).toBe(5)
    // 1.4.2 三条随 1.5.1 升版降为历史组第三，原字面一字未动（逐字源＝`docs/design/1.4.2-release-notes.md`，Chief 2026-11-30 令 #W269）。
    expect(RELEASE_NOTES['1.4.2']?.length).toBe(3)
    // 1.4.1 五条随 1.5.1 升版降为历史组第四，原字面一字未动（逐字源＝`docs/design/1.4.1-release-notes.md`，定稿 586fdc79，Chief 2026-11-30 令 #W256／#W258）。
    expect(RELEASE_NOTES['1.4.1']?.length).toBe(5)
    // 1.4.0 五条随 1.5.0 升版已降为历史组第五，原字面一字未动（仍要断言内容存在）。
    expect(RELEASE_NOTES['1.4.0']?.length).toBe(5)
    // 1.3.2 三条降为历史组第四，一字未动（Chief 2026-11-29T10:58Z 令定稿 #W200）。
    expect(RELEASE_NOTES['1.3.2']?.length).toBe(3)
    // 1.3.1 四条降为历史组第五，一字未动（Chief 2026-11-29T09:2xZ 令定稿 #W182）。
    expect(RELEASE_NOTES['1.3.1']?.length).toBe(4)
    // 1.3.0 四条降为历史组第六，一字未动（Chief 2026-11-29T06:23Z 令定稿 D-092）。
    expect(RELEASE_NOTES['1.3.0']?.length).toBe(4)
    // 历史组：1.2.0 三条降为历史组第七（Chief 2026-11-28T16:05Z 令定稿 D-074，三条一字未动）。
    expect(RELEASE_NOTES['1.2.0']?.length).toBe(3)
    // 1.1.0 四条降为历史组，仍是四条（三条用户直接感知、第四条构建身份进包）。
    expect(RELEASE_NOTES['1.1.0']?.length).toBe(4)
    expect(RELEASE_NOTES['1.0.1']?.length).toBe(1)
    const notes = RELEASE_NOTES['1.0.0']
    expect(notes).toBeDefined()
    expect(notes?.length).toBeGreaterThanOrEqual(3)
    expect(notes?.length).toBeLessThanOrEqual(6)
    // 历史组也是普通键：一条以上、不是空数组占位（折叠区要真的有内容可看）。
    expect(RELEASE_NOTES['0.28.0']?.length).toBeGreaterThanOrEqual(1)
    expect(RELEASE_NOTES['0.25.0']?.length).toBeGreaterThanOrEqual(1)
  })

  // 1.12.2 三条逐字落表，不多不少（多一条就是文案被顺手加了，少一条就是漏落）。
  // 只写用户看得见的一件事：命令栏「格式」在格内编辑态下不再把光标赶出格子（行内命令落本格、面板按格内口径置灰）。
  it('当前版 1.12.2 恰好三条', () => {
    expect(RELEASE_NOTES['1.12.2']).toEqual([
      '表格格子里选中文字后点命令栏的「格式」，不再退出格子编辑，加粗、斜体、删除线、下划线、行内代码、清除格式和链接直接作用在选中的那几个字上，快捷键与正文一致',
      '在格子里用命令栏的格式命令，光标不再跳出表格，表格外面的正文也不会被改到',
      '命令栏「格式」面板在格子里打开时，段落、图片、表格、代码块、注释这些格内容不下的项显示为灰色、点不动，与格内右键菜单同一口径',
    ])
  })

  // 1.12.1 三条降为历史组第一后仍是三条、原字面一字未动（护栏：升号时不许顺手改写历史）。
  it('历史组 1.12.1 仍是三条、原字面未动', () => {
    expect(RELEASE_NOTES['1.12.1']).toEqual([
      '表格格子里选中文字可以加粗、斜体、删除线、下划线、行内代码、清除格式和链接，快捷键与正文一致',
      '格子里没有默认快捷键的高亮、上标、下标、行内公式，在格内右键菜单里同样可用',
      '在格子里点菜单里的格式命令不再改到表格外面的正文，也不再把光标抢出格子',
    ])
  })

  // 1.12.0 三条降为历史组第一后仍是三条、原字面一字未动（护栏：升号时不许顺手改写历史）。
  it('历史组 1.12.0 仍是三条、原字面未动', () => {
    expect(RELEASE_NOTES['1.12.0']).toEqual([
      'Windows 上的快捷键与 Typora 对齐：F8 专注模式、F9 打字机模式、Ctrl+Shift+L 侧栏开关、Ctrl+Shift+T 切换亮暗主题、Ctrl+\\ 清除格式',
      '列表与引用块里按标题不再把前面的符号顶掉，加粗里按 Ctrl+I 变成粗斜体而不是只剩斜体，删除线里嵌的下标能正常显示',
      'macOS 上标题只占一行、文件名只出现一次，原来标题下面那排按钮全部收进菜单，设置可用 ⌘, 打开；Windows 观感没有任何变化',
    ])
  })

  // 1.11.0 两条降为历史组后仍是两条、原字面一字未动（护栏：升号时不许顺手改写历史）。
  it('历史组 1.11.0 仍是两条、原字面未动', () => {
    expect(RELEASE_NOTES['1.11.0']).toEqual([
      'macOS 版外观照 mac 习惯重做：工具条与标签条各自成一条、描边更细、圆角更小、侧栏去掉白卡',
      'macOS 版给窗口左上角红绿灯留出位置，按住工具条空白处可以拖动窗口',
    ])
  })

  /**
   * 永久护栏（Chief 2026-11-25 令）：版本号与文案表键之间必须有机器约束。
   *
   * 为什么要有这一条：0.29.0 先在 `6326c1c` 升了版本号、表键到 `a69f44f` 才补上；
   * 中间那段树上 `notesFor(app.getVersion())` 命中不到任何键，关于页「更新内容」
   * 整块不渲染，而这块 e2e 零覆盖——357 条全绿也照不出来，只能等真机暴露。
   * 断言不写死版本字面量：升版只改 `apps/desktop/package.json`，这条自动跟。
   */
  it('表键必须含 apps/desktop/package.json 的 version（当前 manifest=2.1.3；升版漏加键在这里红，不等真机）', () => {
    const manifest = JSON.parse(
      readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8'),
    ) as { version: string }
    expect(Object.keys(RELEASE_NOTES)).toContain(manifest.version)
    // 护栏命中当前版本：notesFor(manifest.version) 必须拿到一组（不是 null）
    expect(notesFor(manifest.version)).not.toBeNull()
  })

  it('notesFor 精确命中当前版本，返回表里那一组（不复制、不排序、不过滤）', () => {
    expect(notesFor('2.1.3')).toBe(RELEASE_NOTES['2.1.3'])
    expect(notesFor('0.29.0')).toBe(RELEASE_NOTES['0.29.0'])
  })

  it('历史组同样能按精确键取到（数据层不按「是不是当前版」做区分）', () => {
    expect(notesFor('2.1.2')).toBe(RELEASE_NOTES['2.1.2'])
    expect(notesFor('2.1.1')).toBe(RELEASE_NOTES['2.1.1'])
    expect(notesFor('2.1.0')).toBe(RELEASE_NOTES['2.1.0'])
    expect(notesFor('2.0.11')).toBe(RELEASE_NOTES['2.0.11'])
    expect(notesFor('2.0.10')).toBe(RELEASE_NOTES['2.0.10'])
    expect(notesFor('2.0.9')).toBe(RELEASE_NOTES['2.0.9'])
    expect(notesFor('2.0.8')).toBe(RELEASE_NOTES['2.0.8'])
    expect(notesFor('2.0.7')).toBe(RELEASE_NOTES['2.0.7'])
    expect(notesFor('2.0.6')).toBe(RELEASE_NOTES['2.0.6'])
    expect(notesFor('2.0.5')).toBe(RELEASE_NOTES['2.0.5'])
    expect(notesFor('2.0.4')).toBe(RELEASE_NOTES['2.0.4'])
    expect(notesFor('2.0.3')).toBe(RELEASE_NOTES['2.0.3'])
    expect(notesFor('2.0.2')).toBe(RELEASE_NOTES['2.0.2'])
    expect(notesFor('2.0.1')).toBe(RELEASE_NOTES['2.0.1'])
    expect(notesFor('2.0.0')).toBe(RELEASE_NOTES['2.0.0'])
    expect(notesFor('2.0.0-beta.2')).toBe(RELEASE_NOTES['2.0.0-beta.2'])
    expect(notesFor('2.0.0-beta.1')).toBe(RELEASE_NOTES['2.0.0-beta.1'])
    expect(notesFor('2.0.0-alpha.1')).toBe(RELEASE_NOTES['2.0.0-alpha.1'])
    expect(notesFor('2.0.0-alpha.0')).toBe(RELEASE_NOTES['2.0.0-alpha.0'])
    expect(notesFor('0.25.0')).toBe(RELEASE_NOTES['0.25.0'])
  })

  it('notesFor 未命中返回 null，不回落上一版本（0.29.1／0.28.1 都拿不到 0.29.0 的条目）', () => {
    expect(notesFor('0.29.1')).toBeNull()
    expect(notesFor('0.28.1')).toBeNull()
    expect(notesFor('0.27.0')).toBeNull()
    expect(notesFor('0.27.1')).toBeNull()
    expect(notesFor('2.0.0-beta.0')).toBeNull()
    expect(notesFor('2.0.0-beta.3')).toBeNull()
    expect(notesFor('')).toBeNull()
  })

  it('notesFor(null)（浏览器腿无桥）返回 null，不猜版本', () => {
    expect(notesFor(null)).toBeNull()
  })

  it('不做 semver 范围匹配：带构建元数据／前导 v 的串也不算命中', () => {
    expect(notesFor('v0.29.0')).toBeNull()
    expect(notesFor('0.29.0-beta')).toBeNull()
  })

  it('historyFor 排除当前版本：2.1.3 下剩 2.1.2／2.1.1／2.1.0／2.0.11／2.0.10／2.0.9／2.0.8／2.0.7／2.0.6／2.0.5／2.0.4／2.0.3／2.0.2／2.0.1／2.0.0／2.0.0-beta.2／2.0.0-beta.1／2.0.0-alpha.1／2.0.0-alpha.0／1.12.2／1.12.1／1.12.0／1.11.0／1.10.2／1.10.1／1.10.0／1.9.2／1.9.1／1.9.0／1.8.0／1.7.1／1.7.0／1.6.1／1.6.0／1.5.4／1.5.3／1.5.2／1.5.1／1.5.0／1.4.3／1.4.2／1.4.1／1.4.0／1.3.2／1.3.1／1.3.0／1.2.0／1.1.0／1.0.1／1.0.0／0.32.1／0.31.0／0.30.0／0.29.0／0.28.0／0.25.0 五十五组，新→旧', () => {
    expect(historyFor('2.1.3')).toEqual([
      { version: '2.1.2', notes: RELEASE_NOTES['2.1.2'] },
      { version: '2.1.1', notes: RELEASE_NOTES['2.1.1'] },
      { version: '2.1.0', notes: RELEASE_NOTES['2.1.0'] },
      { version: '2.0.11', notes: RELEASE_NOTES['2.0.11'] },
      { version: '2.0.10', notes: RELEASE_NOTES['2.0.10'] },
      { version: '2.0.9', notes: RELEASE_NOTES['2.0.9'] },
      { version: '2.0.8', notes: RELEASE_NOTES['2.0.8'] },
      { version: '2.0.7', notes: RELEASE_NOTES['2.0.7'] },
      { version: '2.0.6', notes: RELEASE_NOTES['2.0.6'] },
      { version: '2.0.5', notes: RELEASE_NOTES['2.0.5'] },
      { version: '2.0.4', notes: RELEASE_NOTES['2.0.4'] },
      { version: '2.0.3', notes: RELEASE_NOTES['2.0.3'] },
      { version: '2.0.2', notes: RELEASE_NOTES['2.0.2'] },
      { version: '2.0.1', notes: RELEASE_NOTES['2.0.1'] },
      { version: '2.0.0', notes: RELEASE_NOTES['2.0.0'] },
      { version: '2.0.0-beta.2', notes: RELEASE_NOTES['2.0.0-beta.2'] },
      { version: '2.0.0-beta.1', notes: RELEASE_NOTES['2.0.0-beta.1'] },
      { version: '2.0.0-alpha.1', notes: RELEASE_NOTES['2.0.0-alpha.1'] },
      { version: '2.0.0-alpha.0', notes: RELEASE_NOTES['2.0.0-alpha.0'] },
      { version: '1.12.2', notes: RELEASE_NOTES['1.12.2'] },
      { version: '1.12.1', notes: RELEASE_NOTES['1.12.1'] },
      { version: '1.12.0', notes: RELEASE_NOTES['1.12.0'] },
      { version: '1.11.0', notes: RELEASE_NOTES['1.11.0'] },
      { version: '1.10.2', notes: RELEASE_NOTES['1.10.2'] },
      { version: '1.10.1', notes: RELEASE_NOTES['1.10.1'] },
      { version: '1.10.0', notes: RELEASE_NOTES['1.10.0'] },
      { version: '1.9.2', notes: RELEASE_NOTES['1.9.2'] },
      { version: '1.9.1', notes: RELEASE_NOTES['1.9.1'] },
      { version: '1.9.0', notes: RELEASE_NOTES['1.9.0'] },
      { version: '1.8.0', notes: RELEASE_NOTES['1.8.0'] },
      { version: '1.7.1', notes: RELEASE_NOTES['1.7.1'] },
      { version: '1.7.0', notes: RELEASE_NOTES['1.7.0'] },
      { version: '1.6.1', notes: RELEASE_NOTES['1.6.1'] },
      { version: '1.6.0', notes: RELEASE_NOTES['1.6.0'] },
      { version: '1.5.4', notes: RELEASE_NOTES['1.5.4'] },
      { version: '1.5.3', notes: RELEASE_NOTES['1.5.3'] },
      { version: '1.5.2', notes: RELEASE_NOTES['1.5.2'] },
      { version: '1.5.1', notes: RELEASE_NOTES['1.5.1'] },
      { version: '1.5.0', notes: RELEASE_NOTES['1.5.0'] },
      { version: '1.4.3', notes: RELEASE_NOTES['1.4.3'] },
      { version: '1.4.2', notes: RELEASE_NOTES['1.4.2'] },
      { version: '1.4.1', notes: RELEASE_NOTES['1.4.1'] },
      { version: '1.4.0', notes: RELEASE_NOTES['1.4.0'] },
      { version: '1.3.2', notes: RELEASE_NOTES['1.3.2'] },
      { version: '1.3.1', notes: RELEASE_NOTES['1.3.1'] },
      { version: '1.3.0', notes: RELEASE_NOTES['1.3.0'] },
      { version: '1.2.0', notes: RELEASE_NOTES['1.2.0'] },
      { version: '1.1.0', notes: RELEASE_NOTES['1.1.0'] },
      { version: '1.0.1', notes: RELEASE_NOTES['1.0.1'] },
      { version: '1.0.0', notes: RELEASE_NOTES['1.0.0'] },
      { version: '0.32.1', notes: RELEASE_NOTES['0.32.1'] },
      { version: '0.31.0', notes: RELEASE_NOTES['0.31.0'] },
      { version: '0.30.0', notes: RELEASE_NOTES['0.30.0'] },
      { version: '0.29.0', notes: RELEASE_NOTES['0.29.0'] },
      { version: '0.28.0', notes: RELEASE_NOTES['0.28.0'] },
      { version: '0.25.0', notes: RELEASE_NOTES['0.25.0'] },
    ])
    // 当前版本自己不会出现在历史里（反向也成立：0.25.0 视角下剩 2.1.3／2.1.2／2.1.1／2.1.0／2.0.11／2.0.10／2.0.9／2.0.8／2.0.7／2.0.6／2.0.5／2.0.4／2.0.3／2.0.2／2.0.1／2.0.0／2.0.0-beta.2／2.0.0-beta.1／2.0.0-alpha.1／2.0.0-alpha.0／1.12.2／1.12.1／1.12.0／1.11.0／1.10.2／1.10.1／1.10.0／1.9.2／1.9.1／1.9.0／1.8.0／1.7.1／1.7.0／1.6.1／1.6.0／1.5.4／1.5.3／1.5.2／1.5.1／1.5.0／1.4.3／1.4.2／1.4.1／1.4.0／1.3.2／1.3.1／1.3.0／1.2.0／1.1.0／1.0.1／1.0.0／0.32.1／0.31.0／0.30.0／0.29.0／0.28.0）。
    expect(historyFor('0.25.0').map((entry) => entry.version)).toEqual([
      '2.1.3',
      '2.1.2',
      '2.1.1',
      '2.1.0',
      '2.0.11',
      '2.0.10',
      '2.0.9',
      '2.0.8',
      '2.0.7',
      '2.0.6',
      '2.0.5',
      '2.0.4',
      '2.0.3',
      '2.0.2',
      '2.0.1',
      '2.0.0',
      '2.0.0-beta.2',
      '2.0.0-beta.1',
      '2.0.0-alpha.1',
      '2.0.0-alpha.0',
      '1.12.2',
      '1.12.1',
      '1.12.0',
      '1.11.0',
      '1.10.2',
      '1.10.1',
      '1.10.0',
      '1.9.2',
      '1.9.1',
      '1.9.0',
      '1.8.0',
      '1.7.1',
      '1.7.0',
      '1.6.1',
      '1.6.0',
      '1.5.4',
      '1.5.3',
      '1.5.2',
      '1.5.1',
      '1.5.0',
      '1.4.3',
      '1.4.2',
      '1.4.1',
      '1.4.0',
      '1.3.2',
      '1.3.1',
      '1.3.0',
      '1.2.0',
      '1.1.0',
      '1.0.1',
      '1.0.0',
      '0.32.1',
      '0.31.0',
      '0.30.0',
      '0.29.0',
      '0.28.0',
    ])
  })

  it('historyFor 从同一张表派生：非表内版本拿到全部键、新→旧', () => {
    expect(historyFor('0.27.0')).toEqual([
      { version: '2.1.3', notes: RELEASE_NOTES['2.1.3'] },
      { version: '2.1.2', notes: RELEASE_NOTES['2.1.2'] },
      { version: '2.1.1', notes: RELEASE_NOTES['2.1.1'] },
      { version: '2.1.0', notes: RELEASE_NOTES['2.1.0'] },
      { version: '2.0.11', notes: RELEASE_NOTES['2.0.11'] },
      { version: '2.0.10', notes: RELEASE_NOTES['2.0.10'] },
      { version: '2.0.9', notes: RELEASE_NOTES['2.0.9'] },
      { version: '2.0.8', notes: RELEASE_NOTES['2.0.8'] },
      { version: '2.0.7', notes: RELEASE_NOTES['2.0.7'] },
      { version: '2.0.6', notes: RELEASE_NOTES['2.0.6'] },
      { version: '2.0.5', notes: RELEASE_NOTES['2.0.5'] },
      { version: '2.0.4', notes: RELEASE_NOTES['2.0.4'] },
      { version: '2.0.3', notes: RELEASE_NOTES['2.0.3'] },
      { version: '2.0.2', notes: RELEASE_NOTES['2.0.2'] },
      { version: '2.0.1', notes: RELEASE_NOTES['2.0.1'] },
      { version: '2.0.0', notes: RELEASE_NOTES['2.0.0'] },
      { version: '2.0.0-beta.2', notes: RELEASE_NOTES['2.0.0-beta.2'] },
      { version: '2.0.0-beta.1', notes: RELEASE_NOTES['2.0.0-beta.1'] },
      { version: '2.0.0-alpha.1', notes: RELEASE_NOTES['2.0.0-alpha.1'] },
      { version: '2.0.0-alpha.0', notes: RELEASE_NOTES['2.0.0-alpha.0'] },
      { version: '1.12.2', notes: RELEASE_NOTES['1.12.2'] },
      { version: '1.12.1', notes: RELEASE_NOTES['1.12.1'] },
      { version: '1.12.0', notes: RELEASE_NOTES['1.12.0'] },
      { version: '1.11.0', notes: RELEASE_NOTES['1.11.0'] },
      { version: '1.10.2', notes: RELEASE_NOTES['1.10.2'] },
      { version: '1.10.1', notes: RELEASE_NOTES['1.10.1'] },
      { version: '1.10.0', notes: RELEASE_NOTES['1.10.0'] },
      { version: '1.9.2', notes: RELEASE_NOTES['1.9.2'] },
      { version: '1.9.1', notes: RELEASE_NOTES['1.9.1'] },
      { version: '1.9.0', notes: RELEASE_NOTES['1.9.0'] },
      { version: '1.8.0', notes: RELEASE_NOTES['1.8.0'] },
      { version: '1.7.1', notes: RELEASE_NOTES['1.7.1'] },
      { version: '1.7.0', notes: RELEASE_NOTES['1.7.0'] },
      { version: '1.6.1', notes: RELEASE_NOTES['1.6.1'] },
      { version: '1.6.0', notes: RELEASE_NOTES['1.6.0'] },
      { version: '1.5.4', notes: RELEASE_NOTES['1.5.4'] },
      { version: '1.5.3', notes: RELEASE_NOTES['1.5.3'] },
      { version: '1.5.2', notes: RELEASE_NOTES['1.5.2'] },
      { version: '1.5.1', notes: RELEASE_NOTES['1.5.1'] },
      { version: '1.5.0', notes: RELEASE_NOTES['1.5.0'] },
      { version: '1.4.3', notes: RELEASE_NOTES['1.4.3'] },
      { version: '1.4.2', notes: RELEASE_NOTES['1.4.2'] },
      { version: '1.4.1', notes: RELEASE_NOTES['1.4.1'] },
      { version: '1.4.0', notes: RELEASE_NOTES['1.4.0'] },
      { version: '1.3.2', notes: RELEASE_NOTES['1.3.2'] },
      { version: '1.3.1', notes: RELEASE_NOTES['1.3.1'] },
      { version: '1.3.0', notes: RELEASE_NOTES['1.3.0'] },
      { version: '1.2.0', notes: RELEASE_NOTES['1.2.0'] },
      { version: '1.1.0', notes: RELEASE_NOTES['1.1.0'] },
      { version: '1.0.1', notes: RELEASE_NOTES['1.0.1'] },
      { version: '1.0.0', notes: RELEASE_NOTES['1.0.0'] },
      { version: '0.32.1', notes: RELEASE_NOTES['0.32.1'] },
      { version: '0.31.0', notes: RELEASE_NOTES['0.31.0'] },
      { version: '0.30.0', notes: RELEASE_NOTES['0.30.0'] },
      { version: '0.29.0', notes: RELEASE_NOTES['0.29.0'] },
      { version: '0.28.0', notes: RELEASE_NOTES['0.28.0'] },
      { version: '0.25.0', notes: RELEASE_NOTES['0.25.0'] },
    ])
  })

  it('historyFor(null) 也把表里所有键当历史（无当前版本时不排除任何键）', () => {
    expect(historyFor(null).map((entry) => entry.version)).toEqual([
      '2.1.3',
      '2.1.2',
      '2.1.1',
      '2.1.0',
      '2.0.11',
      '2.0.10',
      '2.0.9',
      '2.0.8',
      '2.0.7',
      '2.0.6',
      '2.0.5',
      '2.0.4',
      '2.0.3',
      '2.0.2',
      '2.0.1',
      '2.0.0',
      '2.0.0-beta.2',
      '2.0.0-beta.1',
      '2.0.0-alpha.1',
      '2.0.0-alpha.0',
      '1.12.2',
      '1.12.1',
      '1.12.0',
      '1.11.0',
      '1.10.2',
      '1.10.1',
      '1.10.0',
      '1.9.2',
      '1.9.1',
      '1.9.0',
      '1.8.0',
      '1.7.1',
      '1.7.0',
      '1.6.1',
      '1.6.0',
      '1.5.4',
      '1.5.3',
      '1.5.2',
      '1.5.1',
      '1.5.0',
      '1.4.3',
      '1.4.2',
      '1.4.1',
      '1.4.0',
      '1.3.2',
      '1.3.1',
      '1.3.0',
      '1.2.0',
      '1.1.0',
      '1.0.1',
      '1.0.0',
      '0.32.1',
      '0.31.0',
      '0.30.0',
      '0.29.0',
      '0.28.0',
      '0.25.0',
    ])
  })

  it('版本倒序按数值逐段比较：0.10.0 排在 0.9.0 前（字典序会反过来）', () => {
    expect(compareVersionDesc('0.10.0', '0.9.0')).toBeLessThan(0)
    expect(compareVersionDesc('0.9.0', '0.10.0')).toBeGreaterThan(0)
    expect(compareVersionDesc('1.2.0', '1.10.0')).toBeGreaterThan(0)
    expect(compareVersionDesc('0.28.0', '0.28.0')).toBe(0)
    // 段数不同时缺位按 0 比：1.0 与 1.0.0 等价
    expect(compareVersionDesc('1.0', '1.0.0')).toBe(0)
    // 2.0.0-alpha.1 排在 2.0.0-alpha.0 前，2.0.0-alpha.0 排在 1.12.2 前（alpha 段按数值逐段比）
    expect(compareVersionDesc('2.0.0-alpha.1', '2.0.0-alpha.0')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.0-alpha.0', '2.0.0-alpha.1')).toBeGreaterThan(0)
    expect(compareVersionDesc('2.0.0-alpha.0', '1.12.2')).toBeLessThan(0)
    // 2.1.3 排在 2.1.2 前（同 minor：patch 3 > 2）；2.1.2 排在 2.1.1 前（同 minor：patch 2 > 1）；2.1.1 排在 2.1.0 前（同 minor：patch 1 > 0）；2.1.0 排在 2.0.11 前（跨 minor：1 > 0）；2.0.11 排在 2.0.10 前；2.0.10 排在 2.0.9 前；2.0.9 排在 2.0.8 前；2.0.8 排在 2.0.7 前；2.0.7 排在 2.0.6 前；2.0.6 排在 2.0.5 前；2.0.5 排在 2.0.4 前；2.0.4 排在 2.0.3 前；2.0.3 排在 2.0.2 前；2.0.2 排在 2.0.1 前；2.0.1 排在 2.0.0 前；2.0.0 正式版排在 2.0.0-beta.2 前；2.0.0-beta.2 排在 2.0.0-beta.1 与 2.0.0-beta.1-r3 前；2.0.0-beta.1 排在 2.0.0-alpha.1 前（预发布标识逐段比）；正式版排在预发布版前
    expect(compareVersionDesc('2.1.3', '2.1.2')).toBeLessThan(0)
    expect(compareVersionDesc('2.1.2', '2.1.3')).toBeGreaterThan(0)
    expect(compareVersionDesc('2.1.3', '2.1.1')).toBeLessThan(0)
    expect(compareVersionDesc('2.1.2', '2.1.1')).toBeLessThan(0)
    expect(compareVersionDesc('2.1.1', '2.1.2')).toBeGreaterThan(0)
    expect(compareVersionDesc('2.1.2', '2.1.0')).toBeLessThan(0)
    expect(compareVersionDesc('2.1.1', '2.1.0')).toBeLessThan(0)
    expect(compareVersionDesc('2.1.0', '2.1.1')).toBeGreaterThan(0)
    expect(compareVersionDesc('2.1.1', '2.1.0')).toBeLessThan(0)
    expect(compareVersionDesc('2.1.1', '2.0.11')).toBeLessThan(0)
    expect(compareVersionDesc('2.1.0', '2.0.11')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.11', '2.1.0')).toBeGreaterThan(0)
    expect(compareVersionDesc('2.1.0', '2.0.10')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.11', '2.0.10')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.10', '2.0.11')).toBeGreaterThan(0)
    expect(compareVersionDesc('2.0.11', '2.0.9')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.10', '2.0.9')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.9', '2.0.10')).toBeGreaterThan(0)
    expect(compareVersionDesc('2.0.10', '2.0.8')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.9', '2.0.8')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.8', '2.0.9')).toBeGreaterThan(0)
    expect(compareVersionDesc('2.0.9', '2.0.7')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.8', '2.0.7')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.7', '2.0.8')).toBeGreaterThan(0)
    expect(compareVersionDesc('2.0.8', '2.0.6')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.7', '2.0.6')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.6', '2.0.7')).toBeGreaterThan(0)
    expect(compareVersionDesc('2.0.7', '2.0.5')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.6', '2.0.5')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.5', '2.0.6')).toBeGreaterThan(0)
    expect(compareVersionDesc('2.0.6', '2.0.4')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.5', '2.0.4')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.4', '2.0.5')).toBeGreaterThan(0)
    expect(compareVersionDesc('2.0.5', '2.0.3')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.4', '2.0.3')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.3', '2.0.4')).toBeGreaterThan(0)
    expect(compareVersionDesc('2.0.4', '2.0.2')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.3', '2.0.2')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.2', '2.0.3')).toBeGreaterThan(0)
    expect(compareVersionDesc('2.0.3', '2.0.1')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.2', '2.0.1')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.1', '2.0.2')).toBeGreaterThan(0)
    expect(compareVersionDesc('2.0.2', '2.0.0')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.1', '2.0.0')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.0', '2.0.1')).toBeGreaterThan(0)
    expect(compareVersionDesc('2.0.1', '2.0.0-beta.2')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.0', '2.0.0-beta.2')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.0-beta.2', '2.0.0')).toBeGreaterThan(0)
    expect(compareVersionDesc('2.0.0', '2.0.0-beta.1-r3')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.0-beta.2', '2.0.0-beta.1')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.0-beta.1', '2.0.0-beta.2')).toBeGreaterThan(0)
    expect(compareVersionDesc('2.0.0-beta.2', '2.0.0-beta.1-r3')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.0-beta.1-r3', '2.0.0-beta.2')).toBeGreaterThan(0)
    expect(compareVersionDesc('2.0.0-beta.1-r3', '2.0.0-beta.1')).toBeLessThan(0)
    // 2.0.0-beta.1 排在 2.0.0-alpha.1 前（预发布标识逐段比：beta > alpha）；正式版排在预发布版前
    expect(compareVersionDesc('2.0.0-beta.1', '2.0.0-alpha.1')).toBeLessThan(0)
    expect(compareVersionDesc('2.0.0-alpha.1', '2.0.0-beta.1')).toBeGreaterThan(0)
    expect(compareVersionDesc('2.0.0-beta.1', '2.0.0')).toBeGreaterThan(0)
    expect(compareVersionDesc('2.0.0', '2.0.0-beta.1')).toBeLessThan(0)
    // 组合验证：数组排序后就是倒序
    expect(['0.9.0', '0.10.0', '0.28.0'].sort(compareVersionDesc)).toEqual([
      '0.28.0',
      '0.10.0',
      '0.9.0',
    ])
    expect(
      ['1.12.2', '2.0.0-alpha.0', '2.0.0-alpha.1', '2.0.0-beta.1', '2.0.0-beta.1-r3', '2.0.0-beta.2', '2.0.0', '2.0.1', '2.0.2', '2.0.3', '2.0.4', '2.0.5', '2.0.6', '2.0.7', '2.0.8', '2.0.9', '2.0.10', '2.0.11', '2.1.0', '2.1.1', '2.1.2', '2.1.3'].sort(
        compareVersionDesc,
      ),
    ).toEqual([
      '2.1.3',
      '2.1.2',
      '2.1.1',
      '2.1.0',
      '2.0.11',
      '2.0.10',
      '2.0.9',
      '2.0.8',
      '2.0.7',
      '2.0.6',
      '2.0.5',
      '2.0.4',
      '2.0.3',
      '2.0.2',
      '2.0.1',
      '2.0.0',
      '2.0.0-beta.2',
      '2.0.0-beta.1-r3',
      '2.0.0-beta.1',
      '2.0.0-alpha.1',
      '2.0.0-alpha.0',
      '1.12.2',
    ])
  })
})

describe('R7-3 2.0.10 预检：当前版本文案不得包含任何历史版本条目（about-release 子串判据）', () => {
  it('当前版（表首）每条 note 对任何历史版本的 note 均不构成子串/整行包含', () => {
    const current = Object.keys(RELEASE_NOTES)[0] as string
    const currentNotes = RELEASE_NOTES[current] ?? []
    const history = historyFor(current)
    const historyNotes = history.flatMap((group) => group.notes)
    for (const note of currentNotes) {
      for (const old of historyNotes) {
        expect(note.includes(old), `当前条包含历史条：${note} ⊃ ${old}`).toBe(false)
      }
    }
  })
})
