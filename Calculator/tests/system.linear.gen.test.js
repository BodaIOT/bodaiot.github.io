'use strict';
// Генераторы систем, часть прогона: см. gen/system-check.js
const { kinds, random } = require('./gen/system-check.js');

kinds('linear', 'degenerate', 'rational', 'parametric', 'trigonometric');
random();
