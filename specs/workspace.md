# Workspaces

A monorepo keeps one specl project per package, because task runners test one package at a time.
The workspace file ties them together so that criterion IDs stay unique across the repository,
agents get one index at the root, and one command gates everything. See ADR-019.
