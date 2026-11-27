import { replaceBlock, type Block } from '../../core/fence'

/**
 * Frozen view of one fenced block: the file text and block span as they were when the block was
 * opened. Every edit rebuilds the file from this snapshot, so the block is never searched for
 * again — typing a fence line inside the block cannot move or duplicate text around it.
 */
export interface BlockView {
  md: string
  block: Block
}

export function openBlockView(md: string, block: Block): BlockView {
  return { md, block }
}

/** File text with the block content replaced by `content`, using the block's fence prefix/EOL. */
export function composeBlockView(view: BlockView, content: string): string {
  return replaceBlock(view.md, view.block, content)
}
