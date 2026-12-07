export function greet(name = "{{name}}"): string {
  return `Hello, ${name}!`;
}

console.log(greet());
