export function greet(name = "{{name}}") {
  return `Hello, ${name}!`;
}

console.log(greet());
