'use strict';
// Эталоны анализа. Ответы выписаны по таблицам и правилам, а не из программы. Сравниваются значения, а не запись.

// [выражение, ответ]
module.exports.derivatives = [
  ['diff(7,x)', '0'], ['diff(x,x)', '1'], ['diff(x^5,x)', '5x^4'], ['diff(1/x,x)', '-1/x^2'], ['diff(sqrt(x),x)', '1/(2sqrt(x))'],
  ['diff(root(3,x),x)', '1/(3root(3,x^2))'], ['diff(x^(-3),x)', '-3/x^4'], ['diff(3x^2-4x+1,x)', '6x-4'], ['diff((2x+1)^7,x)', '14(2x+1)^6'],
  ['diff(e^x,x)', 'e^x'], ['diff(e^(3x),x)', '3e^(3x)'], ['diff(2^x,x)', '2^x*ln(2)'], ['diff(a^x,x)', 'a^x*ln(a)'], ['diff(x^a,x)', 'a*x^(a-1)'],
  ['diff(ln(x),x)', '1/x'], ['diff(log(2,x),x)', '1/(x*ln(2))'], ['diff(ln(3x+1),x)', '3/(3x+1)'], ['diff(ln(abs(x)),x)', '1/x'], ['diff(log(x,2),x)', '-ln(2)/(x*ln(x)^2)'],
  ['diff(sin(x),x)', 'cos(x)'], ['diff(cos(x),x)', '-sin(x)'], ['diff(tan(x),x)', '1/cos(x)^2'], ['diff(cot(x),x)', '-1/sin(x)^2'], ['diff(sec(x),x)', 'sin(x)/cos(x)^2'], ['diff(csc(x),x)', '-cos(x)/sin(x)^2'],
  ['diff(arcsin(x),x)', '1/sqrt(1-x^2)'], ['diff(arccos(x),x)', '-1/sqrt(1-x^2)'], ['diff(arctan(x),x)', '1/(1+x^2)'], ['diff(arccot(x),x)', '-1/(1+x^2)'], ['diff(arcsec(x),x)', '1/(abs(x)*sqrt(x^2-1))'], ['diff(arccsc(x),x)', '-1/(abs(x)*sqrt(x^2-1))'],
  ['diff(sinh(x),x)', 'cosh(x)'], ['diff(cosh(x),x)', 'sinh(x)'], ['diff(tanh(x),x)', '1/cosh(x)^2'], ['diff(coth(x),x)', '-1/sinh(x)^2'], ['diff(sech(x),x)', '-sinh(x)/cosh(x)^2'], ['diff(csch(x),x)', '-cosh(x)/sinh(x)^2'],
  ['diff(arsinh(x),x)', '1/sqrt(x^2+1)'], ['diff(arcosh(x),x)', '1/sqrt(x^2-1)'], ['diff(artanh(x),x)', '1/(1-x^2)'], ['diff(arcoth(x),x)', '1/(1-x^2)'], ['diff(arsech(x),x)', '-1/(x*sqrt(1-x^2))'], ['diff(arcsch(x),x)', '-1/(abs(x)*sqrt(x^2+1))'],
  ['diff(x*sin(x),x)', 'sin(x)+x*cos(x)'], ['diff(sin(x)/x,x)', '(x*cos(x)-sin(x))/x^2'], ['diff(x^2*e^(-x),x)', '(2x-x^2)*e^(-x)'], ['diff(sin(x)^2,x)', '2sin(x)cos(x)'], ['diff(sin(x^2),x)', '2x*cos(x^2)'],
  ['diff(ln(sin(x)),x)', 'cos(x)/sin(x)'], ['diff(sqrt(x^2+1),x)', 'x/sqrt(x^2+1)'], ['diff(e^(sin(x)),x)', 'cos(x)*e^(sin(x))'], ['diff((x+1)/(x-1),x)', '-2/(x-1)^2'], ['diff(x^x,x)', 'x^x*(ln(x)+1)'], ['diff(x^(sin(x)),x)', 'x^(sin(x))*(cos(x)*ln(x)+sin(x)/x)'],
  ['diff(abs(x),x)', 'x/abs(x)'], ['diff(abs(x^2-1),x)', '2x*(x^2-1)/abs(x^2-1)'], ['diff(sign(x),x)', '0'], ['diff(ln(ln(x)),x)', '1/(x*ln(x))'], ['diff(arctan(1/x),x)', '-1/(1+x^2)'], ['diff(ln(x+sqrt(x^2+1)),x)', '1/sqrt(x^2+1)'],
  ['diff(x^5,x,3)', '60x^2'], ['diff(x^5,x,6)', '0'], ['diff(sin(x),x,2)', '-sin(x)'], ['diff(sin(x),x,51)', '-cos(x)'], ['diff(ln(x),x,4)', '-6/x^4'], ['diff(x*e^x,x,10)', '(x+10)*e^x'], ['diff(e^(-x^2),x,2)', '(4x^2-2)*e^(-x^2)'], ['diff(1/(1-x),x,5)', '120/(1-x)^6'], ['diff(x^n,x,2)', 'n*(n-1)*x^(n-2)'], ['diff(sin(x),x,0)', 'sin(x)'],
  ['diff(a*t^2+b*t+c,t)', '2a*t+b'], ['diff(x^2*y^3,y)', '3x^2*y^2'], ['diff(sin(a*x+b),x)', 'a*cos(a*x+b)'], ['diff(x*y,z)', '0'], ['diff(sqrt(a^2-x^2),x)', '-x/sqrt(a^2-x^2)'],
];

// [интеграл, первообразная без постоянной]
module.exports.antiderivatives = [
  ['int(0,x)', '0'], ['int(5,x)', '5x'], ['int(x^2,x)', 'x^3/3'], ['int(3x^2-4x+1,x)', 'x^3-2x^2+x'], ['int(1/x,x)', 'ln(abs(x))'], ['int(1/x^2,x)', '-1/x'], ['int(sqrt(x),x)', '2/3*x*sqrt(x)'], ['int(1/sqrt(x),x)', '2sqrt(x)'], ['int((2x+3)^5,x)', '(2x+3)^6/12'], ['int(1/(2x+3),x)', 'ln(abs(2x+3))/2'],
  ['int(e^x,x)', 'e^x'], ['int(e^(-2x),x)', '-e^(-2x)/2'], ['int(2^x,x)', '2^x/ln(2)'], ['int(sin(x),x)', '-cos(x)'], ['int(cos(3x),x)', 'sin(3x)/3'], ['int(tan(x),x)', '-ln(abs(cos(x)))'], ['int(cot(x),x)', 'ln(abs(sin(x)))'], ['int(1/cos(x)^2,x)', 'tan(x)'], ['int(1/sin(x)^2,x)', '-cot(x)'], ['int(1/sin(x),x)', 'ln(abs(tan(x/2)))'], ['int(1/cos(x),x)', 'ln(abs(tan(x/2+pi/4)))'],
  ['int(1/(x^2+1),x)', 'arctan(x)'], ['int(1/(x^2+4),x)', 'arctan(x/2)/2'], ['int(1/(x^2-1),x)', 'ln(abs((x-1)/(x+1)))/2'], ['int(1/sqrt(1-x^2),x)', 'arcsin(x)'], ['int(1/sqrt(x^2+1),x)', 'arsinh(x)'], ['int(1/sqrt(x^2-1),x)', 'ln(abs(x+sqrt(x^2-1)))'], ['int(sqrt(1-x^2),x)', '(x*sqrt(1-x^2)+arcsin(x))/2'], ['int(sqrt(x^2+1),x)', '(x*sqrt(x^2+1)+arsinh(x))/2'],
  ['int(x/(x^2+1),x)', 'ln(x^2+1)/2'], ['int(1/(x^2+2x+5),x)', 'arctan((x+1)/2)/2'], ['int(1/(x^2+1)^2,x)', 'x/(2(x^2+1))+arctan(x)/2'], ['int(1/(x^3+1),x)', 'ln(abs(x+1))/3-ln(x^2-x+1)/6+arctan((2x-1)/sqrt(3))/sqrt(3)'], ['int(x^3/(x^2+1),x)', 'x^2/2-ln(x^2+1)/2'], ['int(1/(x*(x+1)),x)', 'ln(abs(x/(x+1)))'], ['int((2x+1)/(x^2+x-2),x)', 'ln(abs(x^2+x-2))'], ['int(1/(x^4-1),x)', 'ln(abs((x-1)/(x+1)))/4-arctan(x)/2'], ['int(1/(x^2-2),x)', 'ln(abs((x-sqrt(2))/(x+sqrt(2))))/(2sqrt(2))'],
  ['int(x*e^x,x)', '(x-1)*e^x'], ['int(x^2*e^(-x),x)', '-(x^2+2x+2)*e^(-x)'], ['int(x*sin(x),x)', 'sin(x)-x*cos(x)'], ['int(x^2*cos(x),x)', '(x^2-2)*sin(x)+2x*cos(x)'], ['int(ln(x),x)', 'x*ln(x)-x'], ['int(x*ln(x),x)', 'x^2*ln(x)/2-x^2/4'], ['int(ln(x)^2,x)', 'x*ln(x)^2-2x*ln(x)+2x'], ['int(ln(x)/x,x)', 'ln(x)^2/2'], ['int(1/(x*ln(x)),x)', 'ln(abs(ln(x)))'], ['int(arctan(x),x)', 'x*arctan(x)-ln(x^2+1)/2'], ['int(arcsin(x),x)', 'x*arcsin(x)+sqrt(1-x^2)'], ['int(e^x*sin(x),x)', 'e^x*(sin(x)-cos(x))/2'],
  ['int(x*e^(x^2),x)', 'e^(x^2)/2'], ['int(x*cos(x^2),x)', 'sin(x^2)/2'], ['int(sin(x)*cos(x),x)', 'sin(x)^2/2'], ['int(sin(x)^2,x)', 'x/2-sin(2x)/4'], ['int(cos(x)^3,x)', 'sin(x)-sin(x)^3/3'], ['int(sin(x)^4,x)', '3x/8-sin(2x)/4+sin(4x)/32'], ['int(sin(3x)*cos(2x),x)', '-cos(5x)/10-cos(x)/2'], ['int(tan(x)^2,x)', 'tan(x)-x'], ['int(sin(x)/(1+cos(x)^2),x)', '-arctan(cos(x))'], ['int(1/(1+cos(x)),x)', 'tan(x/2)'], ['int(1/(5+4sin(x)),x)', '2/3*arctan((5tan(x/2)+4)/3)'],
  ['int(sin(sqrt(x)),x)', '2sin(sqrt(x))-2sqrt(x)*cos(sqrt(x))'], ['int(1/(1+sqrt(x)),x)', '2sqrt(x)-2ln(1+sqrt(x))'], ['int(x*sqrt(x+1),x)', '2/5*(x+1)^2*sqrt(x+1)-2/3*(x+1)*sqrt(x+1)'], ['int(1/(x*sqrt(x^2-1)),x)', 'arctan(sqrt(x^2-1))'], ['int(x^2/sqrt(1-x^2),x)', '(arcsin(x)-x*sqrt(1-x^2))/2'], ['int(sqrt(x^2-4)/x,x)', 'sqrt(x^2-4)-2arctan(sqrt(x^2-4)/2)'], ['int(1/(e^x+1),x)', 'x-ln(e^x+1)'], ['int(sqrt(tan(x)),x)', '(arctan(sqrt(2tan(x))+1)+arctan(sqrt(2tan(x))-1))/sqrt(2)+ln((tan(x)-sqrt(2tan(x))+1)/(tan(x)+sqrt(2tan(x))+1))/(2sqrt(2))'],
  ['int(sinh(x),x)', 'cosh(x)'], ['int(tanh(x),x)', 'ln(cosh(x))'], ['int(1/cosh(x)^2,x)', 'tanh(x)'], ['int(x*cosh(x),x)', 'x*sinh(x)-cosh(x)'], ['int(abs(x),x)', 'x*abs(x)/2'], ['int(sign(x),x)', 'abs(x)'], ['int(cos(ln(x)),x)', 'x*(sin(ln(x))+cos(ln(x)))/2'], ['int((x*cos(x)-sin(x))/x^2,x)', 'sin(x)/x'],
  ['int(x^n,x)', 'x^(n+1)/(n+1)'], ['int(a^x,x)', 'a^x/ln(a)'], ['int(sin(a*x),x)', '-cos(a*x)/a'], ['int(e^(a*x)*cos(b*x),x)', 'e^(a*x)*(a*cos(b*x)+b*sin(b*x))/(a^2+b^2)'], ['int(1/(x^2+a^2),x)', 'arctan(x/a)/a'], ['int(1/(a*x+b),x)', 'ln(abs(a*x+b))/a'], ['int(1/sqrt(a^2-x^2),x)', 'arcsin(x/abs(a))'], ['int(x*t^2,t)', 'x*t^3/3'], ['int(1/((x-a)*(x-b)),x)', 'ln(abs((x-a)/(x-b)))/(a-b)'],
];

// [интеграл, значение]
module.exports.definite = [
  ['int(x^2,x,0,1)', '1/3'], ['int(x^2,x,1,0)', '-1/3'], ['int(x,x,2,2)', '0'], ['int(sin(x),x,0,pi)', '2'], ['int(1/x,x,1,e)', '1'], ['int(e^x,x,0,1)', 'e-1'], ['int(ln(x),x,1,e)', '1'], ['int(abs(x),x,-1,2)', '5/2'], ['int(abs(sin(x)),x,0,2pi)', '4'], ['int(sin(x)^2,x,0,pi)', 'pi/2'], ['int(sqrt(1-x^2),x,-1,1)', 'pi/2'], ['int(1/(x^2+1),x,0,1)', 'pi/4'], ['int(x*e^x,x,0,1)', '1'], ['int(tan(x),x,0,pi/4)', 'ln(2)/2'],
  ['int(1/(2+cos(x)),x,0,2pi)', '2pi/sqrt(3)'], ['int(1/(1+sin(x)^2),x,0,pi)', 'pi/sqrt(2)'], ['int(1/(5-4cos(x)),x,0,2pi)', '2pi/3'], ['int(1/(1+tan(x)),x,0,pi/2)', 'pi/4'], ['int(1/(2+cos(x)),x,0,4pi)', '4pi/sqrt(3)'],
  ['int(1/x^2,x,1,inf)', '1'], ['int(e^(-x),x,0,inf)', '1'], ['int(x*e^(-x),x,0,inf)', '1'], ['int(1/(x^2+1),x,-inf,inf)', 'pi'], ['int(1/(x^4+1),x,0,inf)', 'pi/(2sqrt(2))'], ['int(e^(-x)*sin(x),x,0,inf)', '1/2'], ['int(e^(-x^2),x,-inf,inf)', 'sqrt(pi)'], ['int(x^2*e^(-x^2),x,0,inf)', 'sqrt(pi)/4'], ['int(sin(x)/x,x,0,inf)', 'pi/2'], ['int(1/(x*ln(x)^2),x,e,inf)', '1'], ['int(e^(-abs(x)),x,-inf,inf)', '2'],
  ['int(1/sqrt(x),x,0,1)', '2'], ['int(ln(x),x,0,1)', '-1'], ['int(1/sqrt(1-x^2),x,-1,1)', 'pi'], ['int(1/root(3,x),x,-1,8)', '9/2'], ['int(1/sqrt(abs(x)),x,-1,4)', '6'], ['int(1/sqrt(x*(1-x)),x,0,1)', 'pi'], ['int(sqrt(tan(x)),x,0,pi/2)', 'pi/sqrt(2)'], ['int(sin(x^3),x,-1,1)', '0'],
  ['int(t,t,0,x)', 'x^2/2'], ['int(x,x,a,b)', '(b^2-a^2)/2'], ['int(sin(a*x),x,0,pi)', '(1-cos(pi*a))/a'], ['int(cos(t),t,0,x)', 'sin(x)'], ['int(x*x,x,0,x)', 'x^3/3'], ['int(e^(a*x),x,0,1)', '(e^a-1)/a'], ['int(1/(x^2+a^2),x,0,a)', 'pi/(4a)'],
  ['int(int(x*y,x,0,1),y,0,2)', '1'], ['int(int(x*y,x,0,y),y,0,1)', '1/8'], ['int(x^2+1,x,0,3)*2+1', '25'], ['int(int(1/t,t,1,x),x,1,2)', '2ln(2)-1'],
];
// Первообразной среди элементарных функций нет: квадратура, ответ со знаком ≈. Значения из справочников
module.exports.approximate = [
  ['int(e^(-x^2),x,0,1)', 0.7468241328124271], ['int(sin(x)/x,x,0,1)', 0.9460830703671830], ['int(sin(x^2),x,0,1)', 0.3102683017233811], ['int(x^x,x,0,1)', 0.7834305107121344], ['int(arctan(x)/x,x,0,1)', 0.9159655941772190], ['int(ln(sin(x)),x,0,pi/2)', -1.0887930451518011], ['int(x/(e^x-1),x,0,inf)', 1.6449340668482264], ['int(x^3/(e^x-1),x,0,inf)', 6.4939394022668291], ['int(cos(x)/(x^2+1),x,0,inf)', 0.5778636748954609], ['int(sin(x^2),x,0,inf)', 0.6266570686577501], ['int(1/ln(x),x,0,1/2)', -0.3786710430610880],
];
module.exports.diverging = [
  'int(1/x,x,-1,1)', 'int(1/x,x,1,inf)', 'int(1/x,x,0,1)', 'int(sin(x),x,0,inf)', 'int(1/(x-1)^2,x,0,2)', 'int(tan(x),x,0,pi)', 'int(tan(x),x,0,pi/2)', 'int(1/(x*ln(x)),x,2,inf)', 'int(e^x/x,x,1,inf)', 'int(1/ln(x),x,0,2)', 'int(1/(x-pi)^2,x,0,4)', 'int(1/(x^3-2),x,0,2)', 'int(x,x,-inf,inf)', 'int(1/x^2,x,-1,1)', 'int(1/x,x,0,1)+1', 'int(1/sin(x),x,0,1)', 'int(e^x,x,0,inf)', 'int(1/(1-x),x,2,inf)',
];

// [предел, ответ]: выражение, inf, -inf, none (не существует), «none 1,2» (слева и справа), undefined
module.exports.limits = [
  ['lim(x^2+3,x,2)', '7'], ['lim(5,x,3)', '5'], ['lim((x^2-4)/(x-2),x,2)', '4'], ['lim((x^3-1)/(x^2-1),x,1)', '3/2'], ['lim((sqrt(x+1)-1)/x,x,0)', '1/2'], ['lim((sqrt(x+4)-2)/(sqrt(x+9)-3),x,0)', '3/2'], ['lim((root(3,x)-1)/(x-1),x,1)', '1/3'],
  ['lim(sin(x)/x,x,0)', '1'], ['lim(sin(3x)/x,x,0)', '3'], ['lim(tan(3x)/sin(5x),x,0)', '3/5'], ['lim((1-cos(x))/x^2,x,0)', '1/2'], ['lim((x-sin(x))/x^3,x,0)', '1/6'], ['lim((tan(x)-x)/x^3,x,0)', '1/3'], ['lim((tan(x)-sin(x))/x^3,x,0)', '1/2'], ['lim(arcsin(x)/x,x,0)', '1'], ['lim((cos(x)-cos(3x))/x^2,x,0)', '4'], ['lim(sin(pi*x)/(x-1),x,1)', '-pi'], ['lim((1-x)*tan(pi*x/2),x,1)', '2/pi'], ['lim(cot(x)-1/x,x,0)', '0'],
  ['lim((e^x-1)/x,x,0)', '1'], ['lim(ln(1+x)/x,x,0)', '1'], ['lim((2^x-1)/x,x,0)', 'ln(2)'], ['lim((e^x-1-x)/x^2,x,0)', '1/2'], ['lim((e^x-e^(-x)-2x)/(x-sin(x)),x,0)', '2'], ['lim(1/x-1/(e^x-1),x,0)', '1/2'], ['lim(ln(cos(x))/x^2,x,0)', '-1/2'], ['lim((x-1)/ln(x),x,1)', '1'],
  ['lim((1+1/x)^x,x,inf)', 'e'], ['lim((1+2/x)^(3x),x,inf)', 'e^6'], ['lim(((x+1)/(x-1))^x,x,inf)', 'e^2'], ['lim((1+x)^(1/x),x,0)', 'e'], ['lim(cos(x)^(1/x^2),x,0)', 'e^(-1/2)'], ['lim((sin(x)/x)^(1/x^2),x,0)', 'e^(-1/6)'], ['lim(x^x,x,0,+)', '1'], ['lim(x^x,x,0)', '1'], ['lim(x^(1/x),x,inf)', '1'], ['lim((2^x+3^x)^(1/x),x,inf)', '3'],
  ['lim((3x^2+2x)/(5x^2-1),x,inf)', '3/5'], ['lim((x+1)/(x^2+1),x,inf)', '0'], ['lim((x^2+1)/x,x,-inf)', '-inf'], ['lim(x^3,x,-inf)', '-inf'], ['lim(ln(x)/x,x,inf)', '0'], ['lim(x*ln(x),x,0,+)', '0'], ['lim(x^100/e^x,x,inf)', '0'], ['lim(e^x/x^10,x,inf)', 'inf'], ['lim(ln(ln(x))/ln(x),x,inf)', '0'], ['lim(ln(x)^10/x^0.1,x,inf)', '0'], ['lim(x-ln(x),x,inf)', 'inf'],
  ['lim(sqrt(x^2+x)-x,x,inf)', '1/2'], ['lim(sqrt(x^2+x)+x,x,-inf)', '-1/2'], ['lim(x/sqrt(x^2+1),x,-inf)', '-1'], ['lim(root(3,x^3+x^2)-x,x,inf)', '1/3'], ['lim(sqrt(x+sqrt(x))-sqrt(x),x,inf)', '1/2'], ['lim(x*(ln(x+1)-ln(x)),x,inf)', '1'], ['lim(x-ln(e^x+1),x,inf)', '0'],
  ['lim(arctan(x),x,inf)', 'pi/2'], ['lim(arctan(x),x,-inf)', '-pi/2'], ['lim(x*(pi/2-arctan(x)),x,inf)', '1'], ['lim(tanh(x),x,inf)', '1'], ['lim(e^x,x,-inf)', '0'], ['lim(e^(-1/x^2)/x^10,x,0)', '0'],
  ['lim(1/x^2,x,0)', 'inf'], ['lim(1/x,x,0,+)', 'inf'], ['lim(1/x,x,0,-)', '-inf'], ['lim((x+2)/(x-3),x,3,-)', '-inf'], ['lim(ln(x),x,0)', '-inf'], ['lim(tan(x),x,pi/2,-)', 'inf'], ['lim(-1/(x-1)^2,x,1)', '-inf'],
  ['lim(1/x,x,0)', 'none -inf,inf'], ['lim(abs(x)/x,x,0)', 'none -1,1'], ['lim(tan(x),x,pi/2)', 'none inf,-inf'], ['lim(e^(1/x),x,0)', 'none 0,inf'], ['lim(1/(1+e^(1/x)),x,0)', 'none 1,0'], ['lim(arctan(1/x),x,0)', 'none -pi/2,pi/2'], ['lim(sin(x)/abs(x),x,0)', 'none -1,1'],
  ['lim(sin(x),x,inf)', 'none'], ['lim(sin(1/x),x,0)', 'none'], ['lim(x*sin(x),x,inf)', 'none'], ['lim(sqrt(sin(x)),x,inf)', 'none'], ['lim(e^x*sin(x),x,inf)', 'none'], ['lim(sin(x+1)-sin(x),x,inf)', 'none'],
  ['lim(x*sin(1/x),x,0)', '0'], ['lim(sin(x)/x,x,inf)', '0'], ['lim((x+sin(x))/x,x,inf)', '1'], ['lim(x*(2+sin(x)),x,inf)', 'inf'], ['lim(sin(sqrt(x+1))-sin(sqrt(x)),x,inf)', '0'], ['lim(sin(x)^2+cos(x)^2,x,inf)', '1'],
  ['lim(sqrt(x),x,0)', '0'], ['lim(sqrt(x),x,-3)', 'undefined'], ['lim(ln(x),x,-1)', 'undefined'], ['lim(sqrt(x),x,0,-)', 'undefined'], ['lim(arcsin(x),x,inf)', 'undefined'],
  ['lim(sin(a*x)/x,x,0)', 'a'], ['lim((1+a/x)^x,x,inf)', 'e^a'], ['lim((x^2-a^2)/(x-a),x,a)', '2a'], ['lim((sin(x+h)-sin(x))/h,h,0)', 'cos(x)'], ['lim(((x+h)^3-x^3)/h,h,0)', '3x^2'], ['lim((sin(x)-sin(a))/(x-a),x,a)', 'cos(a)'], ['lim((a^x-1)/x,x,0)', 'ln(a)'], ['lim((x^n-1)/(x-1),x,1)', 'n'], ['lim((a*x+b)/(c*x+d),x,inf)', 'a/c'], ['lim(sin(a*x)/sin(b*x),x,0)', 'a/b'],
];

// Ответ зависит от буквы: [задача, { значение буквы: ответ }]. diverges, none и undefined словами, null — программа вправе промолчать
module.exports.letters = [
  ['int(e^(-a*x),x,0,inf)', 'a', { 2: '1/2', 0: 'diverges', '-1': 'diverges' }],
  ['int(x^n,x,0,1)', 'n', { 2: '1/3', '-0.5': '2', '-1': 'diverges', '-2': 'diverges' }],
  ['int(x^n,x,1,inf)', 'n', { '-2': '1', '-1.5': '2', '-1': 'diverges', 0: 'diverges', 3: 'diverges' }],
  ['int(e^(-a*x^2),x,-inf,inf)', 'a', { 1: 'sqrt(pi)', 4: 'sqrt(pi)/2', 0: 'diverges', '-1': 'diverges' }],
  ['int(sin(a*x)/x,x,0,inf)', 'a', { 3: 'pi/2', 0: '0', '-3': '-pi/2' }],
  ['int(sqrt(a^2-x^2),x,0,a)', 'a', { 2: 'pi', 0: '0', '-2': '-pi' }],
  ['int(1/(x^2+a),x)', 'a', { 4: 'arctan(x/2)/2', 0: '-1/x', '-1': 'ln(abs((x-1)/(x+1)))/2' }],
  ['int(x^n,x)', 'n', { 2: 'x^3/3', '-1': null }],
  ['int(1/t,t,1,x)', 'x', { 2: 'ln(2)', 0.5: '-ln(2)', '-1': null }],
  ['int(1/(x+a),x,0,1)', 'a', { 1: 'ln(2)', 3: 'ln(4/3)', '-0.5': null, '-3': null }],
  ['int(1/(x*ln(x)^a),x,2,inf)', 'a', { 2: '1/ln(2)', 1: 'diverges', 0: 'diverges' }],
  ['lim(e^(a*x),x,inf)', 'a', { 1: 'inf', 0: '1', '-1': '0' }],
  ['lim(a*x,x,inf)', 'a', { 1: 'inf', 0: '0', '-1': '-inf' }],
  ['lim(x^a,x,inf)', 'a', { 0.5: 'inf', 0: '1', '-2': '0' }],
  ['lim(a/x,x,0)', 'a', { 2: 'none -inf,inf', '-2': 'none inf,-inf', 0: '0' }],
  ['lim(arctan(a/x),x,0)', 'a', { 2: 'none -pi/2,pi/2', '-2': 'none pi/2,-pi/2', 0: '0' }],
  ['lim(a*abs(x)/x,x,0)', 'a', { 2: 'none -2,2', '-2': 'none 2,-2', 0: null }],
  ['lim((abs(x)+a*x)/x,x,0)', 'a', { 2: 'none 1,3', 0: 'none -1,1' }],
  ['lim(sin(a*x),x,inf)', 'a', { 1: 'none', '-2': 'none', 0: null }],
  ['lim((x^2+1)/(a*x^2+x),x,inf)', 'a', { 2: '1/2', '-1': '-1', 0: null }],
];

// Узлы внутри выражений, уравнений и неравенств: [задача, ответ в записи tests/line.js]
module.exports.mixed = [
  ['2*int(x,x,0,1)+1', 'value 2'], ['diff(int(e^(t^2),t,0,x),x)', 'value e^x^2'], ['diff(int(sin(t),t,x,x^2),x)', { value: '2x*sin(x^2)-sin(x)' }], ['diff(int(e^(x^2),x),x)', 'value e^x^2'], ['diff(int(x*t,t,0,x),x)', { value: '3x^2/2' }], ['int(diff(x^3,x),x)', 'value x^3+C'], ['lim(diff(x^2,x)/x,x,0)', 'value 2'], ['diff(diff(x^4,x),x)', 'value 12*x^2'], ['diff(lim((1+a/x)^x,x,inf),a)', 'value e^a'], ['lim(int(1/t^2,t,1,x),x,inf)', 'value 1'], ['int(2x,x,1,3)/lim(x,x,2)', 'value 4'], ['2*lim(1/x^2,x,0)+1', 'value inf'], ['lim(1/x^2,x,0)-lim(x,x,inf)', 'undefined'],
  ['2*int(x,x)+int(1,x)', 'value x^2+x+C'], ['int(int(x,x),x)', 'value x^3/6+C_1*x+C_2'], ['int(C*x,x)', 'value C*x^2/2+C_1'], ['int(1/x,x,0,1)+1', 'diverges'],
  ['diff(x^3,x)=3', 'x=-1 | x=1'], ['int(t,t,0,x)=2', 'x=-2 | x=2'], ['diff(ln(x),x)=-1', 'none'], ['int(1/t,t,1,x)=1', 'x=e alt ≈x=2.718282'], ['diff(x^2,x)>4', 'x>2'], ['lim(sin(a*x)/x,x,0)=3', 'a=3'], ['int(2t,t,0,x)<4', 'x>-2; x<2'],
];
module.exports.failed = ['diff(x!,x)', 'diff(x^2,x,1/2)', 'diff(x^2,x,-1)', 'diff(x^n,x,k)', 'int(e^(x^2),x)', 'int(sin(x)/x,x)', 'int(x^x,x)', 'int(e^x/x,x)', 'int(1/ln(x),x)', 'int(x!,x)', 'int(x,x)=2', 'int(cos(t^2),t,0,x)', 'lim(x!/x,x,inf)'];
module.exports.undefinedValues = ['int(sqrt(x),x,-2,-1)', 'int(sqrt(x),x,-1,1)', 'int(ln(x),x,-1,1)', 'diff(1/0,x)', 'int(1/(x-x),x)', 'lim(sqrt(-1-x^2),x,0)'];
