
/**
 * Copyright (c) Facebook, Inc. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

'use strict';

const getParser = require('./../../getParser');

const recast = require('recast');
const types = recast.types.namedTypes;

describe('VariableDeclarators', function() {
  let nodes;
  let Collection;
  let VariableDeclaratorCollection;

  beforeEach(function() {
    jest.resetModules();

    Collection = require('../../Collection');
    VariableDeclaratorCollection =  require('../VariableDeclarator');
    VariableDeclaratorCollection.register();

    nodes = [recast.parse([
      'var foo = 42;',
      'var bar = require("module");',
      'var baz = require("module2");',
      'function first() {',
      '  var x = bar;',
      '  bar.someMethod();',
      '  func1(bar);',
      '}',
      'function func1(bar) {',
      '  var bar = 21;',
      '}',
      'foo.bar();',
      'foo[bar]();',
      'bar.foo();',
      'function second() {',
      '  var blah;',
      '  var obj = {',
      '    blah: 4,',
      '    blah() {},',
      '  };',
      '  obj.blah = 3;',
      '  class A {',
      '    blah = 10',
      '    blah() {}',
      '  }',
      '}',
      'class Foo { @decorator\n*stuff() {} }',
      '<Component foo={foo} />',
    ].join('\n'), {parser: getParser()}).program];
  });

  describe('Traversal', function() {
    it('adds a root method to find variable declarators', function() {
      expect(Collection.fromNodes([]).findVariableDeclarators).toBeDefined();
    });

    it('finds all variable declarators', function() {
      const declarators = Collection.fromNodes(nodes).findVariableDeclarators();
      expect(declarators.getTypes()).toContain('VariableDeclarator');
      expect(declarators.length).toBe(7);
    });

    it('finds variable declarators by name', function() {
      const declarators = Collection.fromNodes(nodes)
        .findVariableDeclarators('bar');
      expect(declarators.length).toBe(2);
    });
  });

  describe('Filters', function() {
    it('finds module imports (require)', function() {
      const declarators = Collection.fromNodes(nodes)
        .findVariableDeclarators()
        .filter(VariableDeclaratorCollection.filters.requiresModule());

      expect(declarators.length).toBe(2);
    });

    it('finds module imports (require) by module name', function() {
      const declarators = Collection.fromNodes(nodes)
        .findVariableDeclarators()
        .filter(VariableDeclaratorCollection.filters.requiresModule('module'));

      expect(declarators.length).toBe(1);
    });

    it('accepts multiple module names', function() {
      const declarators = Collection.fromNodes(nodes)
        .findVariableDeclarators()
        .filter(VariableDeclaratorCollection.filters.requiresModule(
          ['module', 'module2']
        ));

      expect(declarators.length).toBe(2);
    });
  });

  describe('Transform', function() {
    it('renames variable declarations considering scope', function() {
      Collection.fromNodes(nodes)
        .findVariableDeclarators()
        .filter(VariableDeclaratorCollection.filters.requiresModule('module'))
        .renameTo('xyz');

      const identifiers =
        Collection.fromNodes(nodes)
        .find(types.Identifier, {name: 'xyz'});

      expect(identifiers.length).toBe(6);
    });

    it('does not rename things that are not variables', function() {
      Collection.fromNodes(nodes)
        .findVariableDeclarators('blah')
        .renameTo('blarg');

      const identifiers =
        Collection.fromNodes(nodes)
        .find(types.Identifier, {name: 'blarg'});

      expect(identifiers.length).toBe(1);
    });

    it('properly renames a shorthand property that was using the old variable name', function() {
      nodes = [recast.parse([
        'var foo = 42;',
        'var obj2 = {',
        '  foo,',
        '};',
      ].join('\n'), {parser: getParser()}).program];

      // Outputs:
      // var newFoo = 42;
      // var obj2 = {
      //   foo: newFoo,
      // };
      Collection.fromNodes(nodes)
        .findVariableDeclarators('foo').renameTo('newFoo');

      expect(
        Collection.fromNodes(nodes).find(types.Identifier, { name: 'newFoo' }).length
      ).toBe(2);
      expect(
        Collection.fromNodes(nodes).find(types.Identifier, { name: 'foo' }).length
      ).toBe(1);

      expect(
        Collection.fromNodes(nodes).find(types.Property).filter(prop => !prop.value.shorthand).length
      ).toBe(1);
      expect(
        Collection.fromNodes(nodes).find(types.Property).filter(prop => prop.value.shorthand).length
      ).toBe(0);
    });

    it('does not rename React component prop name', function () {
      Collection.fromNodes(nodes)
        .findVariableDeclarators('foo')
        .renameTo('xyz');

      const identifiers = Collection.fromNodes(nodes)
        .find(types.JSXIdentifier, { name: 'foo' });

      expect(identifiers.length).toBe(1);
    });

    it('does not rename JSX open and closing tags that start with a lowercase letter', function () {
      nodes = [recast.parse([
        'var span = useRef(null);',
        'var element = <span ref={span}></span>;',
      ].join('\n'), {parser: getParser()}).program];

      Collection.fromNodes(nodes)
        .findVariableDeclarators('span')
        .renameTo('spanRef');

      const identifiers = Collection.fromNodes(nodes)
        .find(types.JSXIdentifier, { name: 'spanRef' });

      expect(identifiers.length).toBe(0);
    });

    it('does rename JSX open and closing tags that are capitalized', function () {
      nodes = [recast.parse([
        'var Span = require("./Span");',
        'var span = useRef(null);',
        'var element = <Span ref={span}></Span>;',
      ].join('\n'), {parser: getParser()}).program];

      Collection.fromNodes(nodes)
        .findVariableDeclarators('Span')
        .renameTo('SpanComponent');

      const identifiers = Collection.fromNodes(nodes)
        .find(types.JSXIdentifier, { name: 'SpanComponent' });

      expect(identifiers.length).toBe(2);
    });

    it('keeps the exported name when renaming an exported variable', function () {
      const ast = recast.parse([
        'var foo = 42;',
        'export { foo };',
        'export { foo as baz };',
      ].join('\n'), {parser: getParser()});
      nodes = [ast.program];

      Collection.fromNodes(nodes)
        .findVariableDeclarators('foo').renameTo('newFoo');

      expect(recast.print(ast).code).toBe([
        'var newFoo = 42;',
        'export { newFoo as foo };',
        'export { newFoo as baz };',
      ].join('\n'));
    });

    it('does not rename specifiers re-exported from another module', function () {
      const ast = recast.parse([
        'var foo = 42;',
        'export { foo as baz } from "module";',
        'export { foo } from "module2";',
      ].join('\n'), {parser: getParser()});
      nodes = [ast.program];

      Collection.fromNodes(nodes)
        .findVariableDeclarators('foo').renameTo('newFoo');

      expect(recast.print(ast).code).toBe([
        'var newFoo = 42;',
        'export { foo as baz } from "module";',
        'export { foo } from "module2";',
      ].join('\n'));
    });

    describe('block scope', function() {
      const source = [
        'const x = 42;',
        '{',
        '  const x = 47;',
        '  console.log(x);',
        '}',
        'console.log(x);',
      ].join('\n');

      function rename(source, index, parser) {
        const ast = recast.parse(source, {parser: getParser(parser)});
        Collection.fromNodes([ast.program])
          .findVariableDeclarators('x')
          .at(index)
          .renameTo('xyz');
        return recast.print(ast).code;
      }

      it('does not rename a variable that shadows it in a block', function() {
        expect(rename(source, 0)).toBe([
          'const xyz = 42;',
          '{',
          '  const x = 47;',
          '  console.log(x);',
          '}',
          'console.log(xyz);',
        ].join('\n'));
      });

      it('only renames a block scoped variable inside its block', function() {
        expect(rename(source, 1)).toBe([
          'const x = 42;',
          '{',
          '  const xyz = 47;',
          '  console.log(xyz);',
          '}',
          'console.log(x);',
        ].join('\n'));
      });

      it('renames references next to a block that shadows it', function() {
        const source = [
          'var x = 1;',
          'function fn(list) {',
          '  for (const x of list) {',
          '    console.log(x);',
          '  }',
          '  switch (x) {',
          '    case 1:',
          '      let x = 2;',
          '      console.log(x);',
          '  }',
          '  {',
          '    const {a: x} = list;',
          '    class Foo { bar() { return x; } }',
          '  }',
          '  return () => x;',
          '}',
        ].join('\n');
        const expected = [
          'var xyz = 1;',
          'function fn(list) {',
          '  for (const x of list) {',
          '    console.log(x);',
          '  }',
          '  switch (xyz) {',
          '    case 1:',
          '      let x = 2;',
          '      console.log(x);',
          '  }',
          '  {',
          '    const {a: x} = list;',
          '    class Foo { bar() { return x; } }',
          '  }',
          '  return () => xyz;',
          '}',
        ].join('\n');

        expect(rename(source, 0)).toBe(expected);
        expect(rename(source, 0, 'babylon')).toBe(expected);
        expect(rename(source, 0, 'ts')).toBe(expected);
      });

      it('renames a variable declared in a loop or a switch', function() {
        const source = [
          'var x = 1;',
          'for (const x of [x]) {',
          '  console.log(x);',
          '}',
          'switch (x) {',
          '  case 1:',
          '    let x = 2;',
          '    console.log(x);',
          '}',
        ].join('\n');

        expect(rename(source, 1)).toBe([
          'var x = 1;',
          'for (const xyz of [xyz]) {',
          '  console.log(xyz);',
          '}',
          'switch (x) {',
          '  case 1:',
          '    let x = 2;',
          '    console.log(x);',
          '}',
        ].join('\n'));
        expect(rename(source, 2)).toBe([
          'var x = 1;',
          'for (const x of [x]) {',
          '  console.log(x);',
          '}',
          'switch (x) {',
          '  case 1:',
          '    let xyz = 2;',
          '    console.log(xyz);',
          '}',
        ].join('\n'));
      });
    });

    describe('parsing with bablylon', function() {
      it('does not rename object property', function () {
        nodes = [
          recast.parse('var foo = 42; var obj = { foo: null };', {
            parser: getParser('babylon'),
          }).program
        ];
        Collection
          .fromNodes(nodes)
          .findVariableDeclarators('foo').renameTo('newFoo');

        expect(
          Collection.fromNodes(nodes).find(types.Identifier, { name: 'newFoo' }).length
        ).toBe(1);
        expect(
          Collection.fromNodes(nodes).find(types.Identifier, { name: 'foo' }).length
        ).toBe(1);
      })

      it('does not rename object method', function () {
        nodes = [
          recast.parse('var foo = 42; var obj = { foo() {} };', {
            parser: getParser('babylon'),
          }).program
        ];
        Collection
          .fromNodes(nodes)
          .findVariableDeclarators('foo').renameTo('newFoo');

        expect(
          Collection.fromNodes(nodes).find(types.Identifier, { name: 'newFoo' }).length
        ).toBe(1);
        expect(
          Collection.fromNodes(nodes).find(types.Identifier, { name: 'foo' }).length
        ).toBe(1);
      })

      it('does not rename class method', function () {
        nodes = [
          recast.parse('var foo = 42; class A { foo() {} }', {
            parser: getParser('babylon'),
          }).program
        ];
        Collection
          .fromNodes(nodes)
          .findVariableDeclarators('foo').renameTo('newFoo');

        expect(
          Collection.fromNodes(nodes).find(types.Identifier, { name: 'newFoo' }).length
        ).toBe(1);
        expect(
          Collection.fromNodes(nodes).find(types.Identifier, { name: 'foo' }).length
        ).toBe(1);
      })
    });
  });

});
