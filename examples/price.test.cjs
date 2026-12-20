const {price} = require('./price.cjs')
test('regular order', () => expect(price(80)).toBe(80))
test('large order', () => expect(price(120)).toBe(110))
