globals [
  tick-count
]

breed [walkers walker]

walkers-own [
  energy
]

to setup
  clear-all
  set tick-count 0
  
  ; Create some walkers
  create-walkers 50 [
    setxy random-xcor random-ycor
    set energy 100
    set color red
    set size 1
  ]
  
  reset-ticks
end

to go
  if not any? walkers [ stop ]
  
  ask walkers [
    ; Random walk
    rt random 360
    fd 1
    
    ; Lose energy
    set energy energy - 1
    
    ; Change color based on energy
    set color scale-color red energy 0 100
    
    ; Die if no energy
    if energy <= 0 [ die ]
  ]
  
  set tick-count tick-count + 1
  tick
end

to go-forever
  loop [
    go
    if not any? walkers [ stop ]
  ]
end
