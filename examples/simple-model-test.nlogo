; Simple NetLogo Model for Testing NetLogo MCP Extension
; This model demonstrates basic NetLogo functionality that can be controlled via MCP

globals [
  total-population
  average-age
]

turtles-own [
  age
  energy
]

to setup
  clear-all
  
  ; Create some initial turtles
  create-turtles 100 [
    set color red
    set size 1
    set age random 50
    set energy 50 + random 50
    setxy random-xcor random-ycor
  ]
  
  ; Calculate initial statistics
  update-globals
  
  reset-ticks
end

to go
  ; Simple movement and aging
  ask turtles [
    ; Move randomly
    right random 360
    forward 1
    
    ; Age and lose energy
    set age age + 1
    set energy energy - 1
    
    ; Change color based on age
    if age < 10 [ set color green ]
    if age >= 10 and age < 30 [ set color yellow ]
    if age >= 30 [ set color red ]
    
    ; Die if too old or no energy
    if age > 100 or energy <= 0 [ die ]
  ]
  
  ; Reproduce if conditions are met
  ask turtles [
    if energy > 80 and age > 10 and age < 50 [
      if random 100 < 5 [ ; 5% chance
        hatch 1 [
          set age 0
          set energy 50
          set color green
        ]
        set energy energy - 20
      ]
    ]
  ]
  
  update-globals
  tick
end

to update-globals
  set total-population count turtles
  ifelse total-population > 0 [
    set average-age mean [age] of turtles
  ] [
    set average-age 0
  ]
end

; Reporter functions for MCP testing
to-report get-population
  report count turtles
end

to-report get-average-age
  report ifelse-value (count turtles > 0) [mean [age] of turtles] [0]
end

to-report get-energy-stats
  ifelse count turtles > 0 [
    report (list min [energy] of turtles max [energy] of turtles mean [energy] of turtles)
  ] [
    report [0 0 0]
  ]
end









