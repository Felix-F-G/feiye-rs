#!/usr/bin/env bash
# 设置 Rust 工具链环境（dsh Pod 内装在 ../.cargo 与 ../.rustup）
# 用法：source scripts/rust-env.sh
_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export CARGO_HOME="${_ROOT}/../.cargo"
export RUSTUP_HOME="${_ROOT}/../.rustup"
export PATH="${CARGO_HOME}/bin:${PATH}"
# 国内镜像（可选；直连慢时用）
export RUSTUP_DIST_SERVER="${RUSTUP_DIST_SERVER:-https://mirrors.ustc.edu.cn/rust-static}"
export RUSTUP_UPDATE_ROOT="${RUSTUP_UPDATE_ROOT:-https://mirrors.ustc.edu.cn/rust-static/rustup}"
unset _ROOT
