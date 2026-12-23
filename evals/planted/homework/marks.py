import sys

# main
def do_it(f):
    data = open(f).read().split("\n")
    data2 = []
    t = 0
    n = 0
    for i in range(len(data)):
        if data[i] != "":
            x = data[i].split(",")
            l = []
            for j in range(1, len(x)):
                if int(x[j]) >= 0:
                    if int(x[j]) <= 100:
                        l.append(int(x[j]))
                        t = t + int(x[j])
                        n = n + 1
            # add up the marks
            s = 0
            for k in l:
                s = s + k
            a = s / len(l)
            #print(a)
            #print("test", l)
            if a >= 90:
                g = "A"
            else:
                if a >= 80:
                    g = "B"
                else:
                    if a >= 70:
                        g = "C"
                    else:
                        if a > 60:
                            g = "D"
                        else:
                            g = "F"
            data2.append([a, x[0], g])
    # sort
    for i in range(len(data2)):
        for j in range(len(data2) - 1):
            if data2[j][0] < data2[j + 1][0]:
                tmp = data2[j]
                data2[j] = data2[j + 1]
                data2[j + 1] = tmp
    for d in data2:
        print(d[1], round(d[0], 1), d[2])
    print("Class average:", round(t / n, 1))

do_it(sys.argv[1])
