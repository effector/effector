import type {NodePath} from '@babel/traverse'

import type {
  EffectorPluginOptionsNormalized,
  MethodParser,
  PluginState,
} from '../types'

import {applyMethodParsers} from '../util'

type LegacyDomainConfig = Pick<
  EffectorPluginOptionsNormalized,
  | 'transformLegacyDomainMethods'
  | 'importName'
  | 'domainCreators'
  | 'domainMethods'
>

function isDomain(
  node: NodePath['node'] | null | undefined,
  scope: NodePath['scope'],
  config: LegacyDomainConfig,
  seen: Set<NodePath['node']>,
): boolean {
  if (!node || seen.has(node)) return false
  seen.add(node)

  if (node.type === 'Identifier') {
    const binding = scope.getBinding(node.name)
    if (!binding?.constant) return false
    const declaration = binding.path.node
    return (
      declaration.type === 'VariableDeclarator' &&
      declaration.id.type === 'Identifier' &&
      isDomain(declaration.init, binding.path.scope, config, seen)
    )
  }

  if (node.type !== 'CallExpression') return false
  const {callee} = node
  if (callee.type === 'Identifier') {
    const binding = scope.getBinding(callee.name)
    if (!binding) return config.domainCreators.has(callee.name)
    const specifier = binding.path.node
    const declaration = binding.path.parentPath?.node
    return (
      specifier.type === 'ImportSpecifier' &&
      declaration?.type === 'ImportDeclaration' &&
      config.importName.has(declaration.source.value) &&
      config.domainCreators.has(
        specifier.imported.type === 'Identifier'
          ? specifier.imported.name
          : specifier.imported.value,
      )
    )
  }

  return (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.property.type === 'Identifier' &&
    config.domainMethods.domain.has(callee.property.name) &&
    isDomain(callee.object, scope, config, seen)
  )
}

export function processLegacyDomainHooks(
  domainMethodParsers: MethodParser[],
  config: LegacyDomainConfig,
  path: NodePath<any>,
  state: PluginState,
) {
  const node: NodePath['node'] = path.node
  if (!config.transformLegacyDomainMethods || node.type !== 'CallExpression') {
    return
  }
  const {callee} = node
  if (
    callee.type !== 'MemberExpression' ||
    callee.computed ||
    callee.property.type !== 'Identifier'
  ) {
    return
  }
  const {name} = callee.property
  if (
    domainMethodParsers.some(({flag, set}) => flag && set.has(name)) &&
    isDomain(callee.object, path.scope, config, new Set())
  ) {
    applyMethodParsers(domainMethodParsers, path, state, name)
  }
}
