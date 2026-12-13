
/**
 * Copyright (c) Facebook, Inc. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

'use strict';

const Collection = require('../Collection');
const NodeCollection = require('./Node');
const once = require('../utils/once');
const recast = require('recast');

const astNodesAreEquivalent = recast.types.astNodesAreEquivalent;
const b = recast.types.builders;
var types = recast.types.namedTypes;

const VariableDeclarator = recast.types.namedTypes.VariableDeclarator;

/**
* @mixin
*/
const globalMethods = {
  /**
   * Finds all variable declarators, optionally filtered by name.
   *
   * @param {string} name
   * @return {Collection}
   */
  findVariableDeclarators: function(name) {
    const filter = name ? {id: {name: name}} : null;
    return this.find(VariableDeclarator, filter);
  }
};

const filterMethods = {
  /**
   * Returns a function that returns true if the provided path is a variable
   * declarator and requires one of the specified module names.
   *
   * @param {string|Array} names A module name or an array of module names
   * @return {Function}
   */
  requiresModule: function(names) {
    if (names && !Array.isArray(names)) {
      names = [names];
    }
    const requireIdentifier = b.identifier('require');
    return function(path) {
      const node = path.value;
      if (!VariableDeclarator.check(node) ||
          !types.CallExpression.check(node.init) ||
          !astNodesAreEquivalent(node.init.callee, requireIdentifier)) {
        return false;
      }
      return !names ||
        names.some(
          n => astNodesAreEquivalent(node.init.arguments[0], b.literal(n))
        );
    };
  }
};

/**
 * Whether the given declaration is visible only inside the block that
 * contains it (`let`, `const`, classes and functions), unlike `var`.
 */
function isBlockScoped(node) {
  return (
    (types.VariableDeclaration.check(node) && node.kind !== 'var') ||
    types.ClassDeclaration.check(node) ||
    types.FunctionDeclaration.check(node)
  );
}

/**
 * Whether the given node opens a block that `let` and `const` declarations
 * are scoped to.
 */
function isBlock(node) {
  return (
    types.BlockStatement.check(node) ||
    types.Program.check(node) ||
    types.SwitchStatement.check(node) ||
    types.ForStatement.check(node) ||
    types.ForInStatement.check(node) ||
    types.ForOfStatement.check(node) ||
    (types.StaticBlock && types.StaticBlock.check(node)) ||
    (types.TSModuleBlock && types.TSModuleBlock.check(node))
  );
}

/**
 * Finds the closest block around the given path, without leaving the scope
 * that `scopePath` belongs to.
 */
function findBlockPath(path, scopePath) {
  let blockPath = path.parent;
  while (
    blockPath &&
    blockPath !== scopePath &&
    !isBlock(blockPath.node)
  ) {
    blockPath = blockPath.parent;
  }
  return blockPath || scopePath;
}

/**
 * Whether the given pattern (the left side of a declaration) binds `name`.
 */
function patternBindsName(pattern, name) {
  if (!pattern) {
    return false;
  }
  switch (pattern.type) {
    case 'Identifier':
      return pattern.name === name;
    case 'ObjectPattern':
      return pattern.properties.some(
        property => patternBindsName(property.value || property.argument, name)
      );
    case 'ArrayPattern':
      return pattern.elements.some(
        element => patternBindsName(element, name)
      );
    case 'AssignmentPattern':
      return patternBindsName(pattern.left, name);
    default:
      // RestElement, RestProperty, SpreadElementPattern, ...
      return patternBindsName(pattern.argument, name);
  }
}

/**
 * Whether the given block itself declares a block scoped binding for `name`.
 */
function blockDeclaresName(block, name) {
  let statements;
  if (types.SwitchStatement.check(block)) {
    statements = [].concat(...block.cases.map(c => c.consequent));
  } else if (types.ForStatement.check(block)) {
    statements = [block.init];
  } else if (
    types.ForInStatement.check(block) ||
    types.ForOfStatement.check(block)
  ) {
    statements = [block.left];
  } else {
    statements = block.body;
  }

  return statements.some(statement => {
    if (
      types.ExportNamedDeclaration.check(statement) ||
      types.ExportDefaultDeclaration.check(statement)
    ) {
      statement = statement.declaration;
    }
    if (!isBlockScoped(statement)) {
      return false;
    }
    if (types.VariableDeclaration.check(statement)) {
      return statement.declarations.some(
        declarator => patternBindsName(declarator.id, name)
      );
    }
    return patternBindsName(statement.id, name);
  });
}

/**
 * Whether the identifier at `path` is outside of the block scope that
 * `rootPath` stands for: either a block between the two declares its own
 * block scoped binding for `name`, or the identifier is in a part of
 * `rootPath` that its declarations are not visible in.
 */
function isOutOfBlockScope(path, rootPath, name) {
  let child = path;
  let parent = path.parent;
  while (parent) {
    // The discriminant of a `switch` is not part of the block of its cases.
    const inBlock = isBlock(parent.node) && !(
      types.SwitchStatement.check(parent.node) &&
      child.name === 'discriminant'
    );
    if (parent === rootPath) {
      return isBlock(parent.node) && !inBlock;
    }
    if (inBlock && blockDeclaresName(parent.node, name)) {
      return true;
    }
    child = parent;
    parent = parent.parent;
  }
  return false;
}

/**
 * Whether the given function or program scope declares `name`.
 *
 * `scope.declares()` also reports block scoped declarations in nested
 * blocks, which are not visible in the whole scope. Those are handled by
 * `isOutOfBlockScope`, so they are ignored here.
 */
function scopeDeclaresName(scope, name) {
  if (!scope.declares(name)) {
    return false;
  }
  const scopePath = scope.path;
  const scopeBlock = types.Program.check(scopePath.node) ?
    scopePath.node :
    scopePath.node.body;
  return scope.getBindings()[name].some(bindingPath => {
    let declaration = bindingPath.parent;
    while (
      declaration !== scopePath &&
      !types.VariableDeclaration.check(declaration.node) &&
      !isBlockScoped(declaration.node)
    ) {
      declaration = declaration.parent;
    }
    if (declaration === scopePath || !isBlockScoped(declaration.node)) {
      // parameters, `var` declarations, ...
      return true;
    }
    const blockPath = findBlockPath(declaration, scopePath);
    return blockPath === scopePath || blockPath.node === scopeBlock;
  });
}

/**
* @mixin
*/
const transformMethods = {
  /**
   * Renames a variable and all its occurrences.
   *
   * @param {string} newName
   * @return {Collection}
   */
  renameTo: function(newName) {
    // TODO: Include JSXElements
    return this.forEach(function(path) {
      const node = path.value;
      const oldName = node.id.name;
      const rootScope = path.scope;
      // `let`, `const` and other non-`var` declarations are only visible
      // inside the block that contains them.
      const rootPath = isBlockScoped(path.parent.node) ?
        findBlockPath(path.parent, rootScope.path) :
        rootScope.path;
      Collection.fromPaths([rootPath])
        .find(types.Identifier, {name: oldName})
        .filter(function(path) { // ignore non-variables
          const parent = path.parent.node;

          if (
            types.MemberExpression.check(parent) &&
            parent.property === path.node &&
            !parent.computed
          ) {
            // obj.oldName
            return false;
          }

          if (
            types.Property.check(parent) &&
            parent.key === path.node &&
            !parent.computed
          ) {
            // { oldName: 3 }
            return false;
          }

          if (
            types.ObjectProperty.check(parent) &&
            parent.key === path.node &&
            !parent.computed
          ) {
            // { oldName: 3 }
            return false;
          }

          if (
            types.ObjectMethod.check(parent) &&
            parent.key === path.node &&
            !parent.computed
          ) {
            // { oldName() {} }
            return false;
          }

          if (
            types.MethodDefinition.check(parent) &&
            parent.key === path.node &&
            !parent.computed
          ) {
            // class A { oldName() {} }
            return false;
          }

          if (
            types.ClassMethod.check(parent) &&
            parent.key === path.node &&
            !parent.computed
          ) {
            // class A { oldName() {} }
            return false;
          }

          if (
            types.ClassProperty.check(parent) &&
            parent.key === path.node &&
            !parent.computed
          ) {
            // class A { oldName = 3 }
            return false;
          }

          if (types.ExportSpecifier.check(parent)) {
            if (parent.exported === path.node && parent.local !== path.node) {
              // export { oldName }
              return false;
            }
            if (path.parent.parent.node.source) {
              // export { oldName } from 'module'
              return false;
            }
          }

          if (
            types.JSXAttribute.check(parent) &&
            parent.name === path.node &&
            !parent.computed
          ) {
            // <Foo oldName={oldName} />
            return false;
          }

          if (
            (types.JSXOpeningElement.check(parent) || types.JSXClosingElement.check(parent)) &&
            parent.name === path.node &&
            /^[a-z]/.test(path.node.name)
          ) {
            // <oldName></oldName>
            return false;
          }

          return true;
        })
        .forEach(function(path) {
          let scope = path.scope;
          while (scope && scope !== rootScope) {
            if (scopeDeclaresName(scope, oldName)) {
              return;
            }
            scope = scope.parent;
          }
          // identifier must refer to declared variable
          if (scope && !isOutOfBlockScope(path, rootPath, oldName)) {

            // It may look like we filtered out properties,
            // but the filter only ignored property "keys", not "value"s
            // In shorthand properties, "key" and "value" both have an
            // Identifier with the same structure.
            const parent = path.parent.node;
            if (
              types.Property.check(parent) &&
              parent.shorthand &&
              !parent.method
            )  {

              path.parent.get('shorthand').replace(false);
            }

            if (
              types.ExportSpecifier.check(parent) &&
              parent.local === path.node &&
              parent.exported.name === oldName
            ) {
              // `local` and `exported` share the same source range in
              // `export { oldName }`, so force recast to reprint the whole
              // specifier as `export { newName as oldName }`.
              parent.original = null;
            }

            path.get('name').replace(newName);
          }
        });
    });
  }
};


function register() {
  NodeCollection.register();
  Collection.registerMethods(globalMethods);
  Collection.registerMethods(transformMethods, VariableDeclarator);
}

exports.register = once(register);
exports.filters = filterMethods;
