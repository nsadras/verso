# Triangle

```tikz
% Diagram: A right triangle with vertical side a, horizontal side b, hypotenuse c, and angle theta at the lower right.
\begin{tikzpicture}
\draw (0,0) -- (4,0) -- (0,2) -- cycle;
\node[left] at (0,1) {$a$};
\node[below] at (2,0) {$b$};
\node[above right] at (2,1) {$c$};
\draw (3.3,0) arc[start angle=180,end angle=153.435,radius=.7];
\node at (3.05,.22) {$\theta$};
\end{tikzpicture}
```

$$
\sin^2\theta+\cos^2\theta=1
$$
